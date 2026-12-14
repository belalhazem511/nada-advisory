const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const sharp = require('sharp');
const ts = require('typescript');

const load = Module._load;
Module._load = function (id, ...args) {
  if (id === 'next/headers') return { cookies: async () => ({ get: () => undefined }) };
  return load.call(this, id, ...args);
};
require.extensions['.ts'] = (module, file) =>
  module._compile(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText,
    file,
  );

const {
  ImageValidationBusyError,
  ImageValidationCancelledError,
  ImageValidationError,
  ImageValidationGate,
  IMAGE_PROCESSING_TIMEOUT_SECONDS,
  validateImageBuffer,
  validateImageDataUrl,
  validateImageMetadata,
} = require('../lib/image-validation.ts');

async function makeImage(format, background) {
  let pipeline = sharp({
    create: { width: 4, height: 3, channels: 4, background },
  });
  if (format === 'jpeg') pipeline = pipeline.jpeg({ quality: 90 });
  if (format === 'png') pipeline = pipeline.png();
  if (format === 'webp') pipeline = pipeline.webp({ quality: 85 });
  return pipeline.toBuffer();
}

async function expectInvalid(bytes, mime, pattern = /Invalid image|dimensions|animated|format/i) {
  await assert.rejects(validateImageBuffer(bytes, mime), (error) => {
    assert.ok(error instanceof ImageValidationError);
    assert.match(error.message, pattern);
    return true;
  });
}

const zlib = require('node:zlib');

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, 4, 'ascii');
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + data.length)), 8 + data.length);
  return chunk;
}

function insertPngChunks(png, chunks) {
  const iend = png.length - 12;
  assert.equal(png.toString('ascii', iend + 4, iend + 8), 'IEND');
  return Buffer.concat([png.subarray(0, iend), ...chunks, png.subarray(iend)]);
}

function rawTiff(bytes) {
  return bytes.subarray(0, 6).toString('latin1') === 'Exif\0\0' ? bytes.subarray(6) : bytes;
}

function tiffView(bytes) {
  const littleEndian = bytes[0] === 0x49;
  return {
    littleEndian,
    u16: (offset) => (littleEndian ? bytes.readUInt16LE(offset) : bytes.readUInt16BE(offset)),
    u32: (offset) => (littleEndian ? bytes.readUInt32LE(offset) : bytes.readUInt32BE(offset)),
  };
}

function patchOrientation(tiff, orientation) {
  const output = Buffer.from(tiff);
  const view = tiffView(output);
  const offset = view.u32(4);
  const count = view.u16(offset);
  for (let index = 0; index < count; index += 1) {
    const entry = offset + 2 + index * 12;
    if (view.u16(entry) !== 0x0112) continue;
    if (view.littleEndian) output.writeUInt16LE(orientation, entry + 8);
    else output.writeUInt16BE(orientation, entry + 8);
    return output;
  }
  throw new Error('Synthetic EXIF has no orientation tag');
}

function jpegSegment(marker, payload) {
  const segment = Buffer.alloc(4 + payload.length);
  segment[0] = 0xff;
  segment[1] = marker;
  segment.writeUInt16BE(payload.length + 2, 2);
  payload.copy(segment, 4);
  return segment;
}

function tiffEntries(tiff) {
  const view = tiffView(tiff);
  const offset = view.u32(4);
  const count = view.u16(offset);
  const entries = [];
  for (let index = 0; index < count; index += 1) {
    const entry = offset + 2 + index * 12;
    const tag = view.u16(entry);
    const type = view.u16(entry + 2);
    const length = view.u32(entry + 4);
    let value;
    if (type === 3 && length === 1) value = view.u16(entry + 8);
    entries.push({ tag, type, count: length, value });
  }
  return entries;
}

function webpChunks(webp) {
  const chunks = [];
  let offset = 12;
  while (offset < webp.length) {
    const type = webp.toString('ascii', offset, offset + 4);
    const length = webp.readUInt32LE(offset + 4);
    chunks.push({ type, data: Buffer.from(webp.subarray(offset + 8, offset + 8 + length)) });
    offset += 8 + length + (length & 1);
  }
  return chunks;
}

function jpegScanPayloads(jpeg) {
  const scans = [];
  let offset = 2;
  while (offset < jpeg.length) {
    if (jpeg[offset] !== 0xff) throw new Error('Invalid JPEG marker');
    let markerOffset = offset + 1;
    while (jpeg[markerOffset] === 0xff) markerOffset += 1;
    const marker = jpeg[markerOffset];
    if (marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset = markerOffset + 1;
      continue;
    }
    const length = jpeg.readUInt16BE(markerOffset + 1);
    const end = markerOffset + 1 + length;
    if (length < 2 || end > jpeg.length) throw new Error('Invalid JPEG segment');
    if (marker !== 0xda) {
      offset = end;
      continue;
    }
    let cursor = end;
    let nextMarker = -1;
    while (cursor < jpeg.length) {
      if (jpeg[cursor] !== 0xff) {
        cursor += 1;
        continue;
      }
      const markerStart = cursor;
      let codeOffset = cursor + 1;
      while (jpeg[codeOffset] === 0xff) codeOffset += 1;
      const code = jpeg[codeOffset];
      if (code === 0x00 || (code >= 0xd0 && code <= 0xd7)) {
        cursor = codeOffset + 1;
        continue;
      }
      scans.push(Buffer.from(jpeg.subarray(offset, markerStart)));
      nextMarker = markerStart;
      break;
    }
    if (nextMarker < 0) throw new Error('Truncated JPEG scan');
    offset = nextMarker;
  }
  return scans;
}

function pngChunkPayloads(png, type) {
  const payloads = [];
  let offset = 8;
  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset);
    const chunkType = png.toString('ascii', offset + 4, offset + 8);
    if (length > png.length - offset - 12) throw new Error('Invalid PNG chunk length');
    if (chunkType === type) payloads.push(Buffer.from(png.subarray(offset + 8, offset + 8 + length)));
    offset += 12 + length;
    if (chunkType === 'IEND') break;
  }
  return payloads;
}

function pngExif(png) {
  let offset = 8;
  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    if (length > png.length - offset - 12) throw new Error('Invalid PNG chunk length');
    if (type === 'eXIf') return Buffer.from(png.subarray(offset + 8, offset + 8 + length));
    offset += 12 + length;
  }
  return undefined;
}

function rebuildWebp(chunks) {
  const parts = chunks.map((chunk) => {
    const output = Buffer.alloc(8 + chunk.data.length + (chunk.data.length & 1));
    output.write(chunk.type, 0, 4, 'ascii');
    output.writeUInt32LE(chunk.data.length, 4);
    chunk.data.copy(output, 8);
    return output;
  });
  const body = Buffer.concat(parts);
  const output = Buffer.alloc(12 + body.length);
  output.write('RIFF', 0, 4, 'ascii');
  output.writeUInt32LE(body.length + 4, 4);
  output.write('WEBP', 8, 4, 'ascii');
  body.copy(output, 12);
  return output;
}

function textChunk(keyword, text) {
  return pngChunk('tEXt', Buffer.concat([Buffer.from(keyword + '\0', 'latin1'), Buffer.from(text, 'latin1')]));
}

function iTXtChunk(keyword, text, compressed = false) {
  return pngChunk(
    'iTXt',
    Buffer.concat([
      Buffer.from(`${keyword}\0`, 'latin1'),
      Buffer.from([compressed ? 1 : 0, 0]),
      Buffer.from('en\0\0', 'latin1'),
      compressed ? zlib.deflateSync(Buffer.from(text)) : Buffer.from(text),
    ]),
  );
}

function zTXtChunk(keyword, text) {
  return pngChunk(
    'zTXt',
    Buffer.concat([
      Buffer.from(`${keyword}\0`, 'latin1'),
      Buffer.from([0]),
      zlib.deflateSync(Buffer.from(text)),
    ]),
  );
}

const dataUrl = (bytes, type) => `data:image/${type};base64,${bytes.toString('base64')}`;

const SYNTHETIC_EXIF = {
  IFD0: {
    Artist: 'Synthetic Artist',
    Copyright: '(c) Synthetic Artist',
    Make: 'SyntheticCameraCo',
    Model: 'Synthetic-X1000',
    Software: 'SyntheticEditor 9.9',
    ImageDescription: 'private synthetic note',
  },
  IFD3: {
    GPSLatitudeRef: 'N',
    GPSLatitude: '12/1 34/1 5600/100',
    GPSLongitudeRef: 'E',
    GPSLongitude: '78/1 9/1 0/1',
  },
};

const SYNTHETIC_XMP =
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/" dc:rights="Synthetic XMP only"/></rdf:RDF></x:xmpmeta>';

async function syntheticExif() {
  const probe = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#102030' } })
    .withExif(SYNTHETIC_EXIF)
    .jpeg()
    .toBuffer();
  const metadata = await sharp(probe).metadata();
  return patchOrientation(rawTiff(metadata.exif), 6);
}

function assertOnlyAttributionTags(tiff) {
  const entries = tiffEntries(tiff);
  const tags = entries.map((entry) => entry.tag).sort((a, b) => a - b);
  assert.deepEqual(tags, [0x0112, 0x013b, 0x8298]);
  assert.equal(entries.find((entry) => entry.tag === 0x0112).value, 6);
  assert.equal(tags.includes(0x8825), false, 'GPS pointer must be removed');
}

async function main() {
  const opaque = { r: 65, g: 112, b: 184, alpha: 1 };
  const jpeg = await makeImage('jpeg', opaque);
  const png = await makeImage('png', opaque);
  const transparentPng = await makeImage('png', { r: 65, g: 112, b: 184, alpha: 0.35 });
  const webp = await makeImage('webp', opaque);

  for (const [name, bytes, mime] of [
    ['JPEG', jpeg, 'image/jpeg'],
    ['PNG', png, 'image/png'],
    ['transparent PNG', transparentPng, 'image/png'],
    ['WebP', webp, 'image/webp'],
  ]) {
    await validateImageBuffer(bytes, mime);
    console.log(`PASS valid ${name} fully decodes`);
  }

  const pngDataUrl = `data:image/png;base64,${png.toString('base64')}`;
  const prepared = await validateImageDataUrl(pngDataUrl);
  assert.deepEqual(prepared.bytes, png);
  assert.equal(prepared.extension, 'png');
  console.log('PASS validated data URL returns original compressed bytes');

  await expectInvalid(jpeg.subarray(0, jpeg.length - 2), 'image/jpeg');
  console.log('PASS truncated JPEG rejected');
  await expectInvalid(png.subarray(0, png.length - 12), 'image/png');
  console.log('PASS PNG missing its IEND chunk rejected');
  await expectInvalid(webp.subarray(0, webp.length - 8), 'image/webp');
  console.log('PASS truncated WebP rejected');

  const badCrc = Buffer.from(png);
  badCrc[29] ^= 1;
  await expectInvalid(badCrc, 'image/png');
  console.log('PASS PNG chunk CRC mismatch rejected');

  const badWebpLength = Buffer.from(webp);
  badWebpLength.writeUInt32LE(badWebpLength.readUInt32LE(4) - 1, 4);
  await expectInvalid(badWebpLength, 'image/webp');
  console.log('PASS WebP RIFF length mismatch rejected');
  const animatedChunk = Buffer.from([
    0x41,
    0x4e,
    0x49,
    0x4d, // ANIM
    0x06,
    0x00,
    0x00,
    0x00, // six-byte chunk length
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
  ]);
  const animatedWebp = Buffer.concat([webp.subarray(0, 12), animatedChunk, webp.subarray(12)]);
  animatedWebp.writeUInt32LE(animatedWebp.length - 8, 4);
  await expectInvalid(animatedWebp, 'image/webp', /animated/i);
  console.log('PASS animated WebP container rejected');
  await expectInvalid(webp, 'image/png');
  console.log('PASS declared MIME and decoded format mismatch rejected');

  const metadata = (overrides = {}) => ({
    format: 'webp',
    pages: 1,
    width: 4000,
    height: 3000,
    ...overrides,
  });
  validateImageMetadata(metadata(), 'webp');
  validateImageMetadata(metadata({ width: 10_000, height: 4_000 }), 'webp');
  for (const value of [
    metadata({ width: 0 }),
    metadata({ width: Number.NaN }),
    metadata({ width: 10_001 }),
    metadata({ height: 10_001 }),
    metadata({ width: 8_000, height: 5_001 }),
    metadata({ pages: 2 }),
    metadata({ pages: Number.NaN }),
    metadata({ format: 'png' }),
  ]) {
    assert.throws(() => validateImageMetadata(value, 'webp'), ImageValidationError);
  }
  console.log('PASS mocked dimensions, pixel count, frame count and format policies');
  assert.equal(IMAGE_PROCESSING_TIMEOUT_SECONDS, 10);
  console.log('PASS Sharp processing deadline is configured to ten seconds');

  const gate = new ImageValidationGate();
  const releaseActive = await gate.acquire();
  const waiting = gate.acquire();
  await assert.rejects(gate.acquire(), ImageValidationBusyError);
  releaseActive();
  const releaseWaiting = await waiting;
  releaseWaiting();
  const releaseAfterFailure = await gate.acquire();
  releaseAfterFailure();
  console.log('PASS one active and one waiting validation; capacity recovers');

  const releaseWithWaiter = await gate.acquire();
  const abort = new AbortController();
  const cancelled = gate.acquire(abort.signal);
  abort.abort();
  await assert.rejects(cancelled, ImageValidationCancelledError);
  releaseWithWaiter();
  const releaseAfterCancel = await gate.acquire();
  releaseAfterCancel();
  console.log('PASS cancelled waiting request is removed from the bounded queue');

  const processGate = globalThis[Symbol.for('nada-advisory.image-validation-gate')];
  const releaseProcessGate = await processGate.acquire();
  const validationAbort = new AbortController();
  const queuedValidation = validateImageDataUrl(dataUrl(png, 'png'), validationAbort.signal);
  await assert.rejects(validateImageDataUrl(dataUrl(png, 'png')), ImageValidationBusyError);
  validationAbort.abort();
  await assert.rejects(queuedValidation, ImageValidationCancelledError);
  releaseProcessGate();
  const recoveredValidation = await validateImageDataUrl(dataUrl(png, 'png'));
  assert.deepEqual(recoveredValidation.bytes, png);
  console.log('PASS data URL cancellation removes queued work and releases bounded capacity');

  const synthetic = await syntheticExif();
  const jpegBase = await sharp({ create: { width: 9, height: 7, channels: 3, background: '#102030' } })
    .withIccProfile('srgb')
    .jpeg({ quality: 95 })
    .toBuffer();
  const jpegSource = Buffer.concat([
    jpegBase.subarray(0, 2),
    jpegSegment(0xe0, Buffer.concat([Buffer.from('JFXX\0', 'latin1'), Buffer.from('SyntheticPrivateThumbnail')])),
    jpegSegment(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), synthetic])),
    jpegSegment(
      0xe1,
      Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'latin1'), Buffer.from(SYNTHETIC_XMP)]),
    ),
    jpegBase.subarray(2),
  ]);
  const jpegSourceMeta = await sharp(jpegSource).metadata();
  assert.equal(jpegSourceMeta.orientation, 6);
  assert.ok(jpegSource.includes(Buffer.from('SyntheticCameraCo')));
  assert.ok(jpegSource.includes(Buffer.from('private synthetic note')));
  assert.ok(jpegSource.includes(Buffer.from('xmpmeta')));
  const jpegPrepared = await validateImageDataUrl(dataUrl(jpegSource, 'jpeg'));
  const jpegMeta = await sharp(jpegPrepared.bytes).metadata();
  assert.equal(jpegMeta.format, 'jpeg');
  assert.equal(jpegMeta.width, jpegSourceMeta.width);
  assert.equal(jpegMeta.height, jpegSourceMeta.height);
  assert.equal(jpegMeta.orientation, 6);
  assert.deepEqual(jpegMeta.icc, jpegSourceMeta.icc);
  assertOnlyAttributionTags(rawTiff(jpegMeta.exif));
  for (const removed of [
    'SyntheticCameraCo',
    'Synthetic-X1000',
    'SyntheticEditor 9.9',
    'private synthetic note',
    'SyntheticPrivateThumbnail',
    'xmpmeta',
  ])
    assert.equal(jpegPrepared.bytes.includes(Buffer.from(removed)), false, `${removed} must be removed`);
  assert.ok(jpegPrepared.bytes.includes(Buffer.from('Synthetic Artist')));
  assert.ok(jpegPrepared.bytes.includes(Buffer.from('(c) Synthetic Artist')));
  assert.deepEqual(jpegScanPayloads(jpegPrepared.bytes), jpegScanPayloads(jpegSource));
  assert.deepEqual(
    await sharp(jpegPrepared.bytes).rotate().raw().toBuffer(),
    await sharp(jpegSource).rotate().raw().toBuffer(),
    'JPEG pixels must be identical after metadata removal',
  );
  console.log('PASS JPEG metadata is reduced without re-encoding or changing pixels, ICC, or orientation');

  const progressiveBase = await sharp({
    create: { width: 11, height: 9, channels: 3, background: '#243648' },
  })
    .jpeg({ quality: 90, progressive: true })
    .toBuffer();
  const firstScan = progressiveBase.indexOf(Buffer.from([0xff, 0xda]));
  const secondScan = progressiveBase.indexOf(Buffer.from([0xff, 0xda]), firstScan + 2);
  assert.ok(firstScan >= 0 && secondScan > firstScan, 'fixture must contain progressive scans');
  const progressiveXmp = jpegSegment(
    0xe1,
    Buffer.concat([
      Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'latin1'),
      Buffer.from(SYNTHETIC_XMP),
    ]),
  );
  const progressiveSource = Buffer.concat([
    progressiveBase.subarray(0, secondScan),
    progressiveXmp,
    progressiveBase.subarray(secondScan),
  ]);
  const progressivePrepared = await validateImageDataUrl(dataUrl(progressiveSource, 'jpeg'));
  assert.equal(progressivePrepared.bytes.includes(Buffer.from('xmpmeta')), false);
  assert.deepEqual(
    await sharp(progressivePrepared.bytes).raw().toBuffer(),
    await sharp(progressiveSource).raw().toBuffer(),
    'metadata between progressive scans must be removed without changing pixels',
  );
  assert.deepEqual(jpegScanPayloads(progressivePrepared.bytes), jpegScanPayloads(progressiveSource));
  console.log('PASS progressive JPEG metadata between scans is removed with pixels preserved');

  const malformedExifJpeg = Buffer.concat([
    jpeg.subarray(0, 2),
    jpegSegment(
      0xe1,
      Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), Buffer.from('malformed-synthetic-exif')]),
    ),
    jpeg.subarray(2),
  ]);
  const malformedExifPrepared = await validateImageDataUrl(dataUrl(malformedExifJpeg, 'jpeg'));
  assert.equal(malformedExifPrepared.bytes.includes(Buffer.from('malformed-synthetic-exif')), false);
  assert.deepEqual(
    await sharp(malformedExifPrepared.bytes).raw().toBuffer(),
    await sharp(jpeg).raw().toBuffer(),
  );
  console.log('PASS malformed JPEG EXIF is removed without changing decoded pixels');

  const duplicateExifJpeg = Buffer.concat([
    jpegSource.subarray(0, 2),
    jpegSegment(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), synthetic])),
    jpegSource.subarray(2),
  ]);
  await assert.rejects(
    validateImageDataUrl(dataUrl(duplicateExifJpeg, 'jpeg')),
    /Duplicate EXIF metadata/,
  );
  console.log('PASS ambiguous duplicate JPEG EXIF is rejected');

  const pngBase = await sharp({
    create: { width: 9, height: 7, channels: 4, background: { r: 16, g: 32, b: 48, alpha: 0.4 } },
  })
    .withIccProfile('srgb')
    .png()
    .toBuffer();
  const malformedPng = insertPngChunks(pngBase, [
    pngChunk('eXIf', Buffer.from('malformed-synthetic-png-exif')),
  ]);
  const malformedPngPrepared = await validateImageDataUrl(dataUrl(malformedPng, 'png'));
  assert.equal(malformedPngPrepared.bytes.includes(Buffer.from('malformed-synthetic-png-exif')), false);
  assert.deepEqual(
    await sharp(malformedPngPrepared.bytes).raw().toBuffer(),
    await sharp(pngBase).raw().toBuffer(),
  );
  console.log('PASS malformed PNG EXIF is removed without changing decoded pixels');
  const pngSource = insertPngChunks(pngBase, [
    pngChunk('eXIf', synthetic),
    textChunk('Copyright', '(c) Synthetic PNG'),
    textChunk('Author', 'Synthetic PNG Author'),
    textChunk('Comment', 'private synthetic comment'),
    textChunk('Software', 'SyntheticPNGWriter'),
    pngChunk('vpAg', Buffer.from('SyntheticPrivateAncillaryChunk')),
    iTXtChunk('XML:com.adobe.xmp', SYNTHETIC_XMP),
    iTXtChunk('Copyright', '(c) Synthetic iTXt'),
    iTXtChunk('Comment', 'private compressed iTXt', true),
    zTXtChunk('Comment', 'private zTXt comment'),
    pngChunk('tIME', Buffer.from([0x07, 0xe9, 1, 2, 3, 4, 5])),
  ]);
  const pngSourceMeta = await sharp(pngSource).metadata();
  assert.equal(
    tiffEntries(rawTiff(pngExif(pngSource))).find((entry) => entry.tag === 0x0112).value,
    6,
    'the synthetic PNG source must contain orientation 6',
  );
  const pngPrepared = await validateImageDataUrl(dataUrl(pngSource, 'png'));
  const pngMeta = await sharp(pngPrepared.bytes).metadata();
  assert.equal(pngMeta.format, 'png');
  assert.equal(pngMeta.width, pngSourceMeta.width);
  assert.equal(pngMeta.height, pngSourceMeta.height);
  assert.equal(
    tiffEntries(rawTiff(pngExif(pngPrepared.bytes))).find((entry) => entry.tag === 0x0112).value,
    6,
    'PNG EXIF orientation must be preserved in the eXIf chunk',
  );
  assert.equal(pngMeta.hasAlpha, true);
  assert.deepEqual(pngMeta.icc, pngSourceMeta.icc);
  assert.deepEqual(pngChunkPayloads(pngPrepared.bytes, 'IDAT'), pngChunkPayloads(pngSource, 'IDAT'));
  assertOnlyAttributionTags(rawTiff(pngExif(pngPrepared.bytes)));
  for (const removed of [
    'SyntheticCameraCo',
    'Synthetic-X1000',
    'SyntheticEditor 9.9',
    'private synthetic note',
    'private synthetic comment',
    'SyntheticPNGWriter',
    'private zTXt comment',
    'SyntheticPrivateAncillaryChunk',
    'xmpmeta',
  ])
    assert.equal(pngPrepared.bytes.includes(Buffer.from(removed)), false, `${removed} must be removed`);
  for (const kept of ['Synthetic Artist', '(c) Synthetic Artist', '(c) Synthetic PNG', 'Synthetic PNG Author', '(c) Synthetic iTXt'])
    assert.ok(pngPrepared.bytes.includes(Buffer.from(kept)), `${kept} must be preserved`);
  assert.deepEqual(
    await sharp(pngPrepared.bytes).raw().toBuffer(),
    await sharp(pngSource).raw().toBuffer(),
    'PNG pixels and alpha must be identical after metadata removal',
  );
  console.log('PASS PNG text/EXIF and unknown ancillary metadata are reduced while ICC, alpha, orientation, and pixels are preserved');

  const webpBase = await sharp({
    create: { width: 9, height: 7, channels: 4, background: { r: 16, g: 32, b: 48, alpha: 0.4 } },
  })
    .withIccProfile('srgb')
    .webp({ lossless: true })
    .toBuffer();
  const malformedWebpChunks = webpChunks(webpBase);
  malformedWebpChunks.find((chunk) => chunk.type === 'VP8X').data[0] |= 0x08;
  malformedWebpChunks.push({ type: 'EXIF', data: Buffer.from('malformed-synthetic-webp-exif') });
  const malformedWebp = rebuildWebp(malformedWebpChunks);
  const malformedWebpPrepared = await validateImageDataUrl(dataUrl(malformedWebp, 'webp'));
  assert.equal(
    malformedWebpPrepared.bytes.includes(Buffer.from('malformed-synthetic-webp-exif')),
    false,
  );
  assert.deepEqual(
    await sharp(malformedWebpPrepared.bytes).raw().toBuffer(),
    await sharp(webpBase).raw().toBuffer(),
  );
  console.log('PASS malformed WebP EXIF is removed without changing decoded pixels');
  const webpSourceChunks = webpChunks(webpBase);
  const sourceVp8x = webpSourceChunks.find((chunk) => chunk.type === 'VP8X');
  assert.ok(sourceVp8x);
  sourceVp8x.data[0] |= 0x0c;
  webpSourceChunks.push({ type: 'EXIF', data: synthetic });
  webpSourceChunks.push({ type: 'XMP ', data: Buffer.from(SYNTHETIC_XMP) });
  webpSourceChunks.push({ type: 'PRIV', data: Buffer.from('SyntheticPrivateWebPChunk') });
  const webpSource = rebuildWebp(webpSourceChunks);
  const webpSourceMeta = await sharp(webpSource).metadata();
  assert.ok(webpSource.includes(Buffer.from('xmpmeta')));
  const webpPrepared = await validateImageDataUrl(dataUrl(webpSource, 'webp'));
  const webpMeta = await sharp(webpPrepared.bytes).metadata();
  const outputChunks = webpChunks(webpPrepared.bytes);
  const outputVp8x = outputChunks.find((chunk) => chunk.type === 'VP8X');
  assert.equal(outputChunks.some((chunk) => chunk.type === 'XMP '), false);
  assert.equal(outputChunks.some((chunk) => chunk.type === 'PRIV'), false);
  assert.equal((outputVp8x.data[0] & 0x04) === 0, true, 'XMP-present flag must be cleared');
  assert.equal((outputVp8x.data[0] & 0x08) !== 0, true, 'EXIF-present flag must remain for attribution');
  assert.equal(webpMeta.format, 'webp');
  assert.equal(webpMeta.width, webpSourceMeta.width);
  assert.equal(webpMeta.height, webpSourceMeta.height);
  assert.equal(webpMeta.orientation, 6);
  assert.equal(webpMeta.hasAlpha, true);
  assert.deepEqual(webpMeta.icc, webpSourceMeta.icc);
  assert.deepEqual(
    webpChunks(webpPrepared.bytes)
      .filter((chunk) => ['VP8 ', 'VP8L', 'ALPH'].includes(chunk.type))
      .map((chunk) => [chunk.type, chunk.data]),
    webpSourceChunks
      .filter((chunk) => ['VP8 ', 'VP8L', 'ALPH'].includes(chunk.type))
      .map((chunk) => [chunk.type, chunk.data]),
  );
  assertOnlyAttributionTags(rawTiff(webpMeta.exif));
  for (const removed of [
    'SyntheticCameraCo',
    'Synthetic-X1000',
    'SyntheticEditor 9.9',
    'private synthetic note',
    'SyntheticPrivateWebPChunk',
    'xmpmeta',
  ])
    assert.equal(webpPrepared.bytes.includes(Buffer.from(removed)), false, `${removed} must be removed`);
  assert.ok(webpPrepared.bytes.includes(Buffer.from('Synthetic Artist')));
  assert.ok(webpPrepared.bytes.includes(Buffer.from('(c) Synthetic Artist')));
  assert.deepEqual(
    await sharp(webpPrepared.bytes).raw().toBuffer(),
    await sharp(webpSource).raw().toBuffer(),
    'WebP pixels and alpha must be identical after metadata removal',
  );
  console.log('PASS WebP EXIF/XMP metadata is reduced while ICC, alpha, orientation, and pixels are preserved');

  await assert.rejects(validateImageDataUrl('data:image/png;base64,AA==='), ImageValidationError);
  await assert.rejects(validateImageDataUrl('data:image/png;base64,AB=='), ImageValidationError);
  console.log('PASS malformed base64 rejected before image decoding');
  console.log('25 image validation checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
