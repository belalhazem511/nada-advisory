import sharp from 'sharp';
import { isCanonicalBase64 } from './media.mjs';
import { ImageMetadataError, sanitizeImageMetadata } from './image-metadata';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_WIDTH = 10_000;
export const MAX_IMAGE_HEIGHT = 10_000;
export const MAX_IMAGE_PIXELS = 40_000_000;
export const MAX_IMAGE_FRAMES = 1;
export const IMAGE_PROCESSING_TIMEOUT_SECONDS = 10;

const MIME_FORMAT: Record<string, string> = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export class ImageValidationError extends Error {
  constructor(message = 'Invalid image file') {
    super(message);
    this.name = 'ImageValidationError';
  }
}

export class ImageValidationBusyError extends Error {
  readonly retryAfterSeconds = 1;

  constructor() {
    super('Image validation is busy. Please try again.');
    this.name = 'ImageValidationBusyError';
  }
}

export class ImageValidationCancelledError extends Error {
  constructor() {
    super('Image validation request was cancelled');
    this.name = 'ImageValidationCancelledError';
  }
}

type Waiter = {
  signal?: AbortSignal;
  resolve: (release: () => void) => void;
  reject: (error: Error) => void;
  onAbort?: () => void;
};

/** A single active validation and one bounded waiting request per process. */
export class ImageValidationGate {
  private active = false;
  private readonly queue: Waiter[] = [];

  acquire(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) return Promise.reject(new ImageValidationCancelledError());
    if (!this.active) {
      this.active = true;
      return Promise.resolve(this.releaseFactory());
    }
    if (this.queue.length >= 1) return Promise.reject(new ImageValidationBusyError());

    return new Promise((resolve, reject) => {
      const waiter: Waiter = { signal, resolve, reject };
      if (signal) {
        waiter.onAbort = () => {
          const index = this.queue.indexOf(waiter);
          if (index >= 0) this.queue.splice(index, 1);
          signal.removeEventListener('abort', waiter.onAbort!);
          reject(new ImageValidationCancelledError());
        };
        signal.addEventListener('abort', waiter.onAbort, { once: true });
        if (signal.aborted) {
          waiter.onAbort();
          return;
        }
      }
      this.queue.push(waiter);
    });
  }

  private releaseFactory(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      while (this.queue.length) {
        const waiter = this.queue.shift()!;
        if (waiter.signal && waiter.onAbort)
          waiter.signal.removeEventListener('abort', waiter.onAbort);
        if (waiter.signal?.aborted) {
          waiter.reject(new ImageValidationCancelledError());
          continue;
        }
        waiter.resolve(this.releaseFactory());
        return;
      }
      this.active = false;
    };
  }
}

const gateKey = Symbol.for('nada-advisory.image-validation-gate');
const processState = globalThis as typeof globalThis & { [key: symbol]: unknown };
const gate =
  (processState[gateKey] as ImageValidationGate | undefined) ?? new ImageValidationGate();
processState[gateKey] = gate;

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const PNG_CRC_TABLE = new Uint32Array(256);
for (let index = 0; index < PNG_CRC_TABLE.length; index++) {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  PNG_CRC_TABLE[index] = value >>> 0;
}

function invalid(message = 'Invalid image file'): never {
  throw new ImageValidationError(message);
}

function pngCrc32(bytes: Buffer, start: number, end: number): number {
  let crc = 0xffffffff;
  for (let index = start; index < end; index++)
    crc = PNG_CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function validatePngContainer(bytes: Buffer): { width: number; height: number } {
  if (bytes.length < PNG_SIGNATURE.length + 12 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE))
    invalid();

  let offset = 8;
  let sawHeader = false;
  let sawData = false;
  let dataEnded = false;
  let dimensions: { width: number; height: number } | undefined;

  while (offset < bytes.length) {
    if (offset > bytes.length - 12) invalid();
    const length = bytes.readUInt32BE(offset);
    if (length > bytes.length - offset - 12) invalid();

    const typeStart = offset + 4;
    const type = bytes.toString('ascii', typeStart, typeStart + 4);
    if (!/^[A-Za-z]{4}$/.test(type) || type[2] !== type[2].toUpperCase()) invalid();

    const dataStart = offset + 8;
    const crcOffset = dataStart + length;
    if (pngCrc32(bytes, typeStart, crcOffset) !== bytes.readUInt32BE(crcOffset)) invalid();

    if (!sawHeader) {
      if (type !== 'IHDR' || length !== 13) invalid();
      const width = bytes.readUInt32BE(dataStart);
      const height = bytes.readUInt32BE(dataStart + 4);
      if (!width || !height) invalid('Image dimensions are invalid');
      dimensions = { width, height };
      sawHeader = true;
    } else if (type === 'IHDR') {
      invalid();
    }

    if (type === 'acTL') invalid('Animated and multi-page images are not supported');

    if (type === 'IDAT') {
      if (dataEnded) invalid();
      sawData = true;
    } else if (sawData && type !== 'IEND') {
      dataEnded = true;
    }

    offset = crcOffset + 4;
    if (type === 'IEND') {
      if (length !== 0 || !sawData || offset !== bytes.length) invalid();
      return dimensions!;
    }
  }

  invalid();
}

function validateJpegContainer(bytes: Buffer): void {
  if (
    bytes.length < 4 ||
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8 ||
    bytes[bytes.length - 2] !== 0xff ||
    bytes[bytes.length - 1] !== 0xd9
  )
    invalid();
}

function validateWebpContainer(bytes: Buffer): void {
  if (
    bytes.length < 20 ||
    bytes.toString('ascii', 0, 4) !== 'RIFF' ||
    bytes.toString('ascii', 8, 12) !== 'WEBP'
  )
    invalid();
  if (bytes.readUInt32LE(4) + 8 !== bytes.length) invalid();

  let offset = 12;
  let hasImagePayload = false;
  while (offset < bytes.length) {
    if (offset > bytes.length - 8) invalid();
    const type = bytes.toString('ascii', offset, offset + 4);
    const length = bytes.readUInt32LE(offset + 4);
    const paddedLength = length + (length & 1);
    if (paddedLength > bytes.length - offset - 8) invalid();
    if (type === 'ANIM' || type === 'ANMF')
      invalid('Animated and multi-page images are not supported');
    if (type === 'VP8X' && (length < 10 || (bytes[offset + 8] & 0x02) !== 0)) {
      if (length < 10) invalid();
      invalid('Animated and multi-page images are not supported');
    }
    if (type === 'VP8 ' || type === 'VP8L' || type === 'ANMF') hasImagePayload = true;
    offset += 8 + paddedLength;
  }
  if (offset !== bytes.length || !hasImagePayload) invalid();
}

function validateContainer(
  bytes: Buffer,
  format: string,
): { width: number; height: number } | undefined {
  if (format === 'jpeg') {
    validateJpegContainer(bytes);
    return undefined;
  }
  if (format === 'png') return validatePngContainer(bytes);
  if (format === 'webp') {
    validateWebpContainer(bytes);
    return undefined;
  }
  invalid('Choose JPEG, PNG or WebP');
}

export type ImageMetadataForValidation = {
  format?: string;
  pages?: number;
  width?: number;
  height?: number;
  autoOrient?: { width?: number; height?: number };
};

export function validateImageMetadata(
  metadata: ImageMetadataForValidation,
  expectedFormat: string,
): void {
  if (metadata.format !== expectedFormat) invalid('Image format does not match its declared type');
  const pages = metadata.pages ?? 1;
  if (!Number.isSafeInteger(pages) || pages < 1 || pages > MAX_IMAGE_FRAMES)
    invalid('Animated and multi-page images are not supported');

  const width = metadata.autoOrient?.width ?? metadata.width;
  const height = metadata.autoOrient?.height ?? metadata.height;
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0
  )
    invalid('Image dimensions are invalid');
  if (width > MAX_IMAGE_WIDTH || height > MAX_IMAGE_HEIGHT || width * height > MAX_IMAGE_PIXELS)
    invalid('Image dimensions exceed the allowed limits');
}

async function validateImageBufferUnlocked(
  bytes: Buffer,
  declaredMime: string,
  signal?: AbortSignal,
): Promise<void> {
  const expectedFormat = MIME_FORMAT[declaredMime];
  if (!expectedFormat) invalid('Choose JPEG, PNG or WebP');
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) invalid();
  if (bytes.length > MAX_IMAGE_BYTES) invalid('Maximum 5 MB');

  if (signal?.aborted) throw new ImageValidationCancelledError();
  try {
    const containerDimensions = validateContainer(bytes, expectedFormat);

    const metadata = await sharp(bytes, {
      animated: true,
      failOn: 'warning',
      limitInputPixels: MAX_IMAGE_PIXELS,
    })
      .timeout({ seconds: IMAGE_PROCESSING_TIMEOUT_SECONDS })
      .metadata();
    validateImageMetadata(metadata, expectedFormat);
    if (
      containerDimensions &&
      (containerDimensions.width !== metadata.width ||
        containerDimensions.height !== metadata.height)
    )
      invalid('Image dimensions are inconsistent');

    const decoded = await sharp(bytes, {
      failOn: 'warning',
      limitInputPixels: MAX_IMAGE_PIXELS,
      pages: 1,
    })
      .timeout({ seconds: IMAGE_PROCESSING_TIMEOUT_SECONDS })
      .stats();
    if (!decoded.channels.length) invalid();
    if (signal?.aborted) throw new ImageValidationCancelledError();
  } catch (error) {
    if (error instanceof ImageValidationError || error instanceof ImageValidationCancelledError)
      throw error;
    invalid();
  }
}

/** Validate image bytes without modifying them under the shared process gate. */
export async function validateImageBuffer(
  bytes: Buffer,
  declaredMime: string,
  signal?: AbortSignal,
): Promise<void> {
  const release = await gate.acquire(signal);
  try {
    await validateImageBufferUnlocked(bytes, declaredMime, signal);
  } finally {
    release();
  }
}

export async function validateImageDataUrl(
  data: unknown,
  signal?: AbortSignal,
): Promise<{ bytes: Buffer; mime: string; extension: 'jpeg' | 'png' | 'webp' }> {
  const match =
    typeof data === 'string' &&
    data.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new ImageValidationError('Choose JPEG, PNG or WebP');

  const mime = `image/${match[1]}`;
  const encoded = match[2];
  if (!isCanonicalBase64(encoded)) throw new ImageValidationError();
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
  const decodedLength = Math.floor((encoded.length * 3) / 4) - padding;
  if (decodedLength <= 0) throw new ImageValidationError();
  if (decodedLength > MAX_IMAGE_BYTES) throw new ImageValidationError('Maximum 5 MB');

  const format = match[1] as 'jpeg' | 'png' | 'webp';
  const release = await gate.acquire(signal);
  try {
    if (signal?.aborted) throw new ImageValidationCancelledError();
    const bytes = Buffer.from(encoded, 'base64');
    // Validate the original container before removal so malformed chunks or
    // animation markers cannot be hidden by metadata rewriting.
    validateContainer(bytes, format);
    let sanitized: Buffer;
    try {
      sanitized = sanitizeImageMetadata(bytes, format);
    } catch (error) {
      if (error instanceof ImageMetadataError) throw new ImageValidationError(error.message);
      throw error;
    }
    if (signal?.aborted) throw new ImageValidationCancelledError();
    await validateImageBufferUnlocked(sanitized, mime, signal);
    return {
      bytes: sanitized,
      mime,
      extension: format,
    };
  } finally {
    release();
  }
}
