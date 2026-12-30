import { ReleaseMetadata } from '../types';

export function encodeUtf8(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const lo = str.charCodeAt(++i);
      code = 0x10000 + (((code - 0xd800) << 10) | (lo - 0xdc00));
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

const textEncoder = { encode: encodeUtf8 };

/**
 * Validates standard 12-character ISRC codes (with or without hyphens),
 * e.g., NG-AF1-26-00001 or NGAF12600001.
 */
export function normalizeIsrc(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

export function formatIsrc(raw: string): string {
  const clean = normalizeIsrc(raw);
  if (clean.length <= 2) return clean;
  if (clean.length <= 5) return `${clean.slice(0, 2)}-${clean.slice(2)}`;
  if (clean.length <= 7) return `${clean.slice(0, 2)}-${clean.slice(2, 5)}-${clean.slice(5)}`;
  return `${clean.slice(0, 2)}-${clean.slice(2, 5)}-${clean.slice(5, 7)}-${clean.slice(7)}`;
}

export function isValidIsrc(raw: string): boolean {
  const clean = normalizeIsrc(raw);
  if (!clean) return true; // Optional field
  return /^[A-Z]{2}[A-Z0-9]{3}[0-9]{2}[0-9]{5}$/.test(clean);
}

export function hasAnyMetadata(meta?: ReleaseMetadata | null): boolean {
  if (!meta) return false;
  return Boolean(
    meta.title?.trim() ||
      meta.artist?.trim() ||
      meta.album?.trim() ||
      meta.producer?.trim() ||
      meta.isrc?.trim() ||
      meta.year?.trim() ||
      meta.genre?.trim() ||
      (meta.coverArtBytes && meta.coverArtBytes.length > 0)
  );
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function encodeSynchsafe32(n: number): Uint8Array {
  return new Uint8Array([
    (n >> 21) & 0x7f,
    (n >> 14) & 0x7f,
    (n >> 7) & 0x7f,
    n & 0x7f,
  ]);
}

function encodeU32BE(n: number): Uint8Array {
  return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}

function encodeUtf16LEWithBom(str: string): Uint8Array {
  const out = new Uint8Array(2 + str.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    out[2 + i * 2] = code & 0xff;
    out[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  return out;
}

function makeId3TextFrame(frameId: string, value: string): Uint8Array | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const idBytes = textEncoder.encode(frameId.slice(0, 4));
  // Encoding 0x01 = UTF-16 with BOM (universally supported by ID3v2.3 readers + Unicode/Afrobeats accents)
  const textBytes = encodeUtf16LEWithBom(trimmed);
  const payload = new Uint8Array(1 + textBytes.length);
  payload[0] = 0x01;
  payload.set(textBytes, 1);

  const header = new Uint8Array(10);
  header.set(idBytes, 0);
  header.set(encodeU32BE(payload.length), 4);
  header[8] = 0;
  header[9] = 0;
  return concatBytes([header, payload]);
}

function makeId3ApicFrame(imageBytes: Uint8Array, mime = 'image/jpeg'): Uint8Array {
  const idBytes = textEncoder.encode('APIC');
  const mimeBytes = textEncoder.encode(mime);
  // [encoding=0x00 (ISO-8859-1)][mime\0][pictureType=0x03 Front Cover][description\0][imageBytes]
  const payload = new Uint8Array(1 + mimeBytes.length + 1 + 1 + 1 + imageBytes.length);
  let p = 0;
  payload[p++] = 0x00;
  payload.set(mimeBytes, p);
  p += mimeBytes.length;
  payload[p++] = 0x00;
  payload[p++] = 0x03; // Cover (front)
  payload[p++] = 0x00; // Empty description null terminator
  payload.set(imageBytes, p);

  const header = new Uint8Array(10);
  header.set(idBytes, 0);
  header.set(encodeU32BE(payload.length), 4);
  return concatBytes([header, payload]);
}

/**
 * Builds a spec-compliant ID3v2.3 binary header with Title, Artist, Album,
 * Producer (TPE4), ISRC (TSRC), Year, Genre, Encoder, and Front Cover Art (APIC).
 */
export function buildId3v23Tag(meta: ReleaseMetadata): Uint8Array {
  const frames: Uint8Array[] = [];
  const push = (f: Uint8Array | null) => {
    if (f) frames.push(f);
  };

  push(makeId3TextFrame('TIT2', meta.title || ''));
  push(makeId3TextFrame('TPE1', meta.artist || ''));
  push(makeId3TextFrame('TALB', meta.album || ''));
  push(makeId3TextFrame('TPE4', meta.producer || ''));
  const cleanIsrc = normalizeIsrc(meta.isrc || '');
  if (cleanIsrc) push(makeId3TextFrame('TSRC', cleanIsrc));
  push(makeId3TextFrame('TYER', (meta.year || '').slice(0, 4)));
  push(makeId3TextFrame('TCON', meta.genre || ''));
  push(makeId3TextFrame('TENC', 'Afromaster Studio DSP'));

  if (meta.coverArtBytes && meta.coverArtBytes.length > 0) {
    frames.push(makeId3ApicFrame(meta.coverArtBytes, meta.coverArtMime || 'image/jpeg'));
  }

  if (frames.length === 0) return new Uint8Array(0);

  const body = concatBytes(frames);
  const header = new Uint8Array(10);
  header.set(textEncoder.encode('ID3'), 0);
  header[3] = 3; // ID3v2.3
  header[4] = 0;
  header[5] = 0; // Flags
  header.set(encodeSynchsafe32(body.length), 6);

  return concatBytes([header, body]);
}

function writeAsciiFixed(buf: Uint8Array, offset: number, maxLen: number, str: string): void {
  const bytes = textEncoder.encode(str);
  const n = Math.min(maxLen, bytes.length);
  for (let i = 0; i < n; i++) {
    buf[offset + i] = bytes[i];
  }
}

function wrapRiffChunk(fourCC: string, payload: Uint8Array): Uint8Array {
  const pad = payload.length % 2;
  const out = new Uint8Array(8 + payload.length + pad);
  const view = new DataView(out.buffer);
  out.set(textEncoder.encode(fourCC.slice(0, 4)), 0);
  view.setUint32(4, payload.length, true);
  out.set(payload, 8);
  return out;
}

/**
 * Builds an EBU Tech 3285 Broadcast Wave Format (`bext`) chunk for pro DAW & distributor ingestion.
 */
export function buildBwfBextChunk(meta: ReleaseMetadata, sampleRate: number): Uint8Array {
  const codingHistory = `A=PCM,F=${sampleRate},W=24,M=stereo,T=Afromaster Studio DSP\r\n`;
  const histBytes = textEncoder.encode(codingHistory);
  const payload = new Uint8Array(602 + histBytes.length);
  const view = new DataView(payload.buffer);

  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10); // YYYY-MM-DD
  const timeStr = now.toISOString().slice(11, 19); // HH:MM:SS
  const cleanIsrc = normalizeIsrc(meta.isrc || '');

  const desc = [meta.title, meta.artist, meta.album].filter(Boolean).join(' - ');
  writeAsciiFixed(payload, 0, 256, desc || 'Afromaster Studio Master');
  writeAsciiFixed(payload, 256, 32, meta.producer || meta.artist || 'Afromaster Studio');
  writeAsciiFixed(payload, 288, 32, cleanIsrc || `AFRO-${Date.now()}`);
  writeAsciiFixed(payload, 320, 10, dateStr);
  writeAsciiFixed(payload, 330, 8, timeStr);
  // TimeReference (64-bit sample count since midnight) = 0
  view.setUint16(346, 1, true); // BWF Version 1
  // Embed ISRC into UMID ASCII slot if present
  if (cleanIsrc) {
    writeAsciiFixed(payload, 348, 64, `ISRC:${cleanIsrc}`);
  }
  payload.set(histBytes, 602);

  return wrapRiffChunk('bext', payload);
}

/**
 * Builds a standard RIFF `LIST`/`INFO` chunk (`INAM`, `IART`, `IPRD`, `IENG`, `ISRC`, `ICRD`, `IGNR`, `ISFT`).
 */
export function buildRiffListInfoChunk(meta: ReleaseMetadata): Uint8Array {
  const fields: Array<[string, string]> = [
    ['INAM', meta.title || ''],
    ['IART', meta.artist || ''],
    ['IPRD', meta.album || ''],
    ['IENG', meta.producer || ''],
    ['ISRC', normalizeIsrc(meta.isrc || '')],
    ['ICRD', meta.year || ''],
    ['IGNR', meta.genre || ''],
    ['ISFT', 'Afromaster Studio DSP'],
  ];

  const subChunks: Uint8Array[] = [textEncoder.encode('INFO')];
  for (const [id, val] of fields) {
    const trimmed = val.trim();
    if (!trimmed) continue;
    const raw = textEncoder.encode(`${trimmed}\0`);
    subChunks.push(wrapRiffChunk(id, raw));
  }

  if (subChunks.length <= 1) return new Uint8Array(0);
  return wrapRiffChunk('LIST', concatBytes(subChunks));
}

/**
 * Wraps an ID3v2.3 binary tag inside a standard RIFF `id3 ` chunk for WAV cover art & ISRC compatibility.
 */
export function buildRiffId3Chunk(meta: ReleaseMetadata): Uint8Array {
  const tag = buildId3v23Tag(meta);
  if (tag.length === 0) return new Uint8Array(0);
  return wrapRiffChunk('id3 ', tag);
}
