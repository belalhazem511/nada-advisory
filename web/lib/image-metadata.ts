// Lossless metadata sanitization for newly uploaded images.
//
// The compressed pixel data is never decoded or re-encoded here. Only container
// metadata segments/chunks are rewritten or removed, so dimensions, colour
// samples, transparency, and compression quality stay byte-for-byte identical.
// EXIF is reduced to orientation plus artist/copyright attribution; camera,
// device, GPS, serial, software, timestamp, and free-form comment fields are
// dropped.
export type ImageFormat = 'jpeg' | 'png' | 'webp';

export class ImageMetadataError extends Error {
  constructor(message = 'Image metadata could not be processed') {
    super(message);
    this.name = 'ImageMetadataError';
  }
}

const EXIF_HEADER = Buffer.from('Exif\0\0', 'latin1');
const JFIF_HEADER = Buffer.from('JFIF\0', 'latin1');
const XMP_HEADER = Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'latin1');
const ICC_HEADER = Buffer.from('ICC_PROFILE\0', 'latin1');
const MAX_ASCII_TAG_BYTES = 2048;

const ORIENTATION_TAG = 0x0112;
const ARTIST_TAG = 0x013b;
const COPYRIGHT_TAG = 0x8298;

type TiffReader = {
  littleEndian: boolean;
  read16: (offset: number) => number;
  read32: (offset: number) => number;
};

type TiffTag = { tag: number; type: number; count: number; data: Buffer };

function tiffReader(bytes: Buffer): TiffReader | undefined {
  if (bytes.length < 8) return undefined;
  const littleEndian = bytes[0] === 0x49 && bytes[1] === 0x49;
  const bigEndian = bytes[0] === 0x4d && bytes[1] === 0x4d;
  if (!littleEndian && !bigEndian) return undefined;
  const read16 = littleEndian
    ? (offset: number) => bytes.readUInt16LE(offset)
    : (offset: number) => bytes.readUInt16BE(offset);
  const read32 = littleEndian
    ? (offset: number) => bytes.readUInt32LE(offset)
    : (offset: number) => bytes.readUInt32BE(offset);
  if (read16(2) !== 42) return undefined;
  return { littleEndian, read16, read32 };
}

function asciiTagValue(raw: Buffer): Buffer | undefined {
  let end = raw.length;
  while (end > 0 && raw[end - 1] === 0) end -= 1;
  const clean: number[] = [];
  for (let index = 0; index < end; index += 1) if (raw[index] !== 0) clean.push(raw[index]);
  if (clean.length === 0) return undefined;
  return Buffer.concat([Buffer.from(clean), Buffer.from([0])]);
}

/**
 * Reduce a TIFF/EXIF payload to orientation, Artist, and Copyright.
 * Returns undefined when none of those fields are present, so the caller can
 * drop the metadata entirely. Malformed metadata is treated as absent.
 */
function minimalExif(bytes: Buffer): Buffer | undefined {
  const reader = tiffReader(bytes);
  if (!reader) return undefined;

  const ifdOffset = reader.read32(4);
  if (ifdOffset < 8 || ifdOffset > bytes.length - 2) return undefined;
  const count = reader.read16(ifdOffset);
  if (count === 0 || count > 512) return undefined;
  if (ifdOffset + 2 + count * 12 + 4 > bytes.length) return undefined;

  let orientation: number | undefined;
  let artist: Buffer | undefined;
  let copyright: Buffer | undefined;

  for (let index = 0; index < count; index += 1) {
    const entry = ifdOffset + 2 + index * 12;
    const tag = reader.read16(entry);
    const type = reader.read16(entry + 2);
    const length = reader.read32(entry + 4);
    if (tag === ORIENTATION_TAG && orientation === undefined) {
      if (type === 3 && length === 1) {
        const value = reader.read16(entry + 8);
        if (value >= 1 && value <= 8) orientation = value;
      }
      continue;
    }
    if (tag !== ARTIST_TAG && tag !== COPYRIGHT_TAG) continue;
    if (type !== 2 || length === 0 || length > MAX_ASCII_TAG_BYTES) continue;
    let start: number;
    if (length <= 4) start = entry + 8;
    else {
      const offset = reader.read32(entry + 8);
      if (offset > bytes.length - length) continue;
      start = offset;
    }
    const value = asciiTagValue(bytes.subarray(start, start + length));
    if (!value) continue;
    if (tag === ARTIST_TAG && artist === undefined) artist = value;
    if (tag === COPYRIGHT_TAG && copyright === undefined) copyright = value;
  }

  const tags: TiffTag[] = [];
  if (orientation !== undefined)
    tags.push({
      tag: ORIENTATION_TAG,
      type: 3,
      count: 1,
      data: Buffer.from([orientation & 0xff, (orientation >> 8) & 0xff, 0, 0]),
    });
  if (artist) tags.push({ tag: ARTIST_TAG, type: 2, count: artist.length, data: artist });
  if (copyright)
    tags.push({ tag: COPYRIGHT_TAG, type: 2, count: copyright.length, data: copyright });
  if (tags.length === 0) return undefined;

  const ifdSize = 2 + tags.length * 12 + 4;
  let dataOffset = 8 + ifdSize;
  if (dataOffset & 1) dataOffset += 1;
  const dataLength = tags.reduce(
    (total, tag) => total + (tag.data.length > 4 ? tag.data.length : 0),
    0,
  );
  const output = Buffer.alloc(dataOffset + dataLength + (dataLength & 1));
  output[0] = 0x49;
  output[1] = 0x49;
  output.writeUInt16LE(42, 2);
  output.writeUInt32LE(8, 4);
  output.writeUInt16LE(tags.length, 8);

  let entry = 10;
  let data = dataOffset;
  for (const tag of tags) {
    output.writeUInt16LE(tag.tag, entry);
    output.writeUInt16LE(tag.type, entry + 2);
    output.writeUInt32LE(tag.count, entry + 4);
    if (tag.data.length <= 4) tag.data.copy(output, entry + 8);
    else {
      output.writeUInt32LE(data, entry + 8);
      tag.data.copy(output, data);
      data += tag.data.length;
    }
    entry += 12;
  }
  output.writeUInt32LE(0, entry);
  return output;
}

function jpegSegment(marker: number, payload: Buffer): Buffer {
  const segment = Buffer.alloc(4 + payload.length);
  segment[0] = 0xff;
  segment[1] = marker;
  segment.writeUInt16BE(payload.length + 2, 2);
  payload.copy(segment, 4);
  return segment;
}

function sanitizedJfif(payload: Buffer): Buffer | undefined {
  if (!payload.subarray(0, JFIF_HEADER.length).equals(JFIF_HEADER) || payload.length < 14)
    return undefined;
  const thumbnailLength = payload[12] * payload[13] * 3;
  if (payload.length !== 14 + thumbnailLength) return undefined;
  if (thumbnailLength === 0) return payload;
  const output = Buffer.from(payload.subarray(0, 14));
  output[12] = 0;
  output[13] = 0;
  return output;
}

function sanitizeJpeg(bytes: Buffer): Buffer {
  const parts: Buffer[] = [bytes.subarray(0, 2)];
  let offset = 2;
  let sawExif = false;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) throw new ImageMetadataError();
    let markerOffset = offset + 1;
    while (markerOffset < bytes.length && bytes[markerOffset] === 0xff) markerOffset += 1;
    if (markerOffset >= bytes.length) throw new ImageMetadataError();
    const marker = bytes[markerOffset];

    if (marker === 0xd9) {
      if (markerOffset !== bytes.length - 1) throw new ImageMetadataError();
      parts.push(bytes.subarray(offset, markerOffset + 1));
      return Buffer.concat(parts);
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(bytes.subarray(offset, markerOffset + 1));
      offset = markerOffset + 1;
      continue;
    }
    if (markerOffset + 2 >= bytes.length) throw new ImageMetadataError();
    const length = bytes.readUInt16BE(markerOffset + 1);
    if (length < 2 || markerOffset + 1 + length > bytes.length) throw new ImageMetadataError();
    const segmentEnd = markerOffset + 1 + length;
    const payload = bytes.subarray(markerOffset + 3, segmentEnd);

    if (marker === 0xda) {
      // Progressive JPEGs contain multiple scans with marker segments between
      // them. Preserve each entropy-coded scan verbatim, but resume parsing at
      // the next unstuffed marker so metadata between scans is also removed.
      parts.push(bytes.subarray(offset, segmentEnd));
      let scanStart = segmentEnd;
      let nextMarker = -1;
      for (let cursor = scanStart; cursor < bytes.length;) {
        if (bytes[cursor] !== 0xff) {
          cursor += 1;
          continue;
        }
        const markerStart = cursor;
        let codeOffset = cursor + 1;
        while (codeOffset < bytes.length && bytes[codeOffset] === 0xff) codeOffset += 1;
        if (codeOffset >= bytes.length) throw new ImageMetadataError();
        const code = bytes[codeOffset];
        if (code === 0x00 || (code >= 0xd0 && code <= 0xd7)) {
          cursor = codeOffset + 1;
          continue;
        }
        parts.push(bytes.subarray(scanStart, markerStart));
        nextMarker = markerStart;
        break;
      }
      if (nextMarker < 0) throw new ImageMetadataError();
      offset = nextMarker;
      continue;
    }

    if (marker === 0xe0) {
      // Keep JFIF density but drop an embedded thumbnail or unknown APP0 data.
      const jfif = sanitizedJfif(payload);
      if (jfif) parts.push(jpegSegment(marker, jfif));
    } else if (marker === 0xee) {
      // Adobe APP14 carries the colour transform needed to decode some JPEGs.
      parts.push(bytes.subarray(offset, segmentEnd));
    } else if (marker === 0xe1) {
      if (payload.subarray(0, EXIF_HEADER.length).equals(EXIF_HEADER)) {
        if (sawExif) throw new ImageMetadataError('Duplicate EXIF metadata is unsupported');
        sawExif = true;
        const exif = minimalExif(payload.subarray(EXIF_HEADER.length));
        if (exif) parts.push(jpegSegment(0xe1, Buffer.concat([EXIF_HEADER, exif])));
      }
      // XMP and unknown APP1 payloads are dropped.
    } else if (marker === 0xe2) {
      if (payload.subarray(0, ICC_HEADER.length).equals(ICC_HEADER))
        parts.push(bytes.subarray(offset, segmentEnd));
    } else if (!(marker >= 0xe0 && marker <= 0xef) && marker !== 0xfe) {
      // Non-APP, non-COM markers (tables, frame header, scan header) are kept.
      parts.push(bytes.subarray(offset, segmentEnd));
    }
    offset = segmentEnd;
  }
  throw new ImageMetadataError();
}

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const PNG_RENDERING_CHUNKS = new Set([
  'bKGD',
  'cHRM',
  'cICP',
  'cLLi',
  'gAMA',
  'hIST',
  'iCCP',
  'mDCv',
  'pHYs',
  'sBIT',
  'sPLT',
  'sRGB',
  'tRNS',
]);
const PNG_CRC_TABLE = new Uint32Array(256);
for (let index = 0; index < PNG_CRC_TABLE.length; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  PNG_CRC_TABLE[index] = value >>> 0;
}

function pngCrc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = PNG_CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, 4, 'ascii');
  data.copy(chunk, 8);
  chunk.writeUInt32BE(pngCrc32(chunk.subarray(4, 8 + data.length)), 8 + data.length);
  return chunk;
}

function pngKeyword(data: Buffer): { keyword: string; end: number } {
  const end = data.indexOf(0);
  return {
    keyword: data
      .toString('latin1', 0, end === -1 ? data.length : end)
      .trim()
      .toLowerCase(),
    end,
  };
}

function sanitizePng(bytes: Buffer): Buffer {
  const parts: Buffer[] = [PNG_SIGNATURE];
  let offset = 8;
  let sawExif = false;
  while (offset < bytes.length) {
    if (offset > bytes.length - 12) throw new ImageMetadataError();
    const length = bytes.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (length > bytes.length - offset - 12) throw new ImageMetadataError();
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    const original = bytes.subarray(offset, end);

    if (type === 'eXIf') {
      if (sawExif) throw new ImageMetadataError('Duplicate EXIF metadata is unsupported');
      sawExif = true;
      const exif = minimalExif(data);
      if (exif) parts.push(pngChunk('eXIf', exif));
    } else if (type === 'tEXt') {
      const { keyword } = pngKeyword(data);
      if (keyword === 'copyright' || keyword === 'author') parts.push(original);
    } else if (type === 'iTXt') {
      const { keyword, end } = pngKeyword(data);
      // Compressed iTXt requires inflating untrusted metadata; only keep the
      // already-uncompressed attribution fields.
      const compressionFlag = end >= 0 && end + 1 < data.length ? data[end + 1] : 1;
      if ((keyword === 'copyright' || keyword === 'author') && compressionFlag === 0)
        parts.push(original);
    } else if (type === 'zTXt' || type === 'tIME' || type === 'dSIG') {
      // Compressed text, timestamps, and now-invalid signatures are dropped.
    } else if (type === 'acTL') {
      // Do not silently turn APNG into a still image by stripping animation.
      throw new ImageMetadataError('Animated and multi-page images are not supported');
    } else if (PNG_RENDERING_CHUNKS.has(type) || type[0] === type[0]?.toUpperCase()) {
      // Retain standardized rendering/color chunks and critical image chunks.
      // Unknown ancillary chunks are not trusted to be free of private data.
      parts.push(original);
    } else {
      // Drop unknown ancillary chunks; they cannot change core pixel decoding.
    }
    offset = end;
  }
  if (offset !== bytes.length) throw new ImageMetadataError();
  return Buffer.concat(parts);
}

type WebpChunk = { type: string; data: Buffer };
const WEBP_IMAGE_CHUNKS = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP']);

function webpChunk(type: string, data: Buffer): Buffer {
  const chunk = Buffer.alloc(8 + data.length + (data.length & 1));
  chunk.write(type, 0, 4, 'ascii');
  chunk.writeUInt32LE(data.length, 4);
  data.copy(chunk, 8);
  return chunk;
}

function sanitizeWebp(bytes: Buffer): Buffer {
  const chunks: WebpChunk[] = [];
  let offset = 12;
  while (offset < bytes.length) {
    if (offset > bytes.length - 8) throw new ImageMetadataError();
    const type = bytes.toString('ascii', offset, offset + 4);
    const length = bytes.readUInt32LE(offset + 4);
    const padded = length + (length & 1);
    if (padded > bytes.length - offset - 8) throw new ImageMetadataError();
    chunks.push({ type, data: Buffer.from(bytes.subarray(offset + 8, offset + 8 + length)) });
    offset += 8 + padded;
  }
  if (offset !== bytes.length) throw new ImageMetadataError();

  let hasExif = false;
  let sawExifChunk = false;
  for (const chunk of chunks) {
    if (chunk.type !== 'EXIF') continue;
    if (sawExifChunk) throw new ImageMetadataError('Duplicate EXIF metadata is unsupported');
    sawExifChunk = true;
    const tiff = chunk.data.subarray(0, EXIF_HEADER.length).equals(EXIF_HEADER)
      ? chunk.data.subarray(EXIF_HEADER.length)
      : chunk.data;
    const exif = minimalExif(tiff);
    if (exif) {
      chunk.data = exif;
      hasExif = true;
    }
  }

  const parts: Buffer[] = [];
  for (const chunk of chunks) {
    if (chunk.type === 'XMP ') continue;
    if (chunk.type === 'EXIF' && !hasExif) continue;
    if (chunk.type !== 'EXIF' && !WEBP_IMAGE_CHUNKS.has(chunk.type)) continue;
    if (chunk.type === 'VP8X') {
      if (chunk.data.length < 10) throw new ImageMetadataError();
      let flags = chunk.data[0] & ~0x04; // clear XMP-present
      if (!hasExif) flags &= ~0x08; // clear EXIF-present
      chunk.data[0] = flags;
    }
    parts.push(webpChunk(chunk.type, chunk.data));
  }
  const body = Buffer.concat(parts);
  const output = Buffer.alloc(12 + body.length);
  output.write('RIFF', 0, 4, 'ascii');
  output.writeUInt32LE(body.length + 4, 4);
  output.write('WEBP', 8, 4, 'ascii');
  body.copy(output, 12);
  return output;
}

/**
 * Strip sensitive metadata from a newly uploaded JPEG, PNG, or WebP without
 * touching compressed pixel data. The returned buffer is what must be stored.
 */
export function sanitizeImageMetadata(bytes: Buffer, format: ImageFormat): Buffer {
  if (format === 'jpeg') return sanitizeJpeg(bytes);
  if (format === 'png') return sanitizePng(bytes);
  if (format === 'webp') return sanitizeWebp(bytes);
  throw new ImageMetadataError();
}
