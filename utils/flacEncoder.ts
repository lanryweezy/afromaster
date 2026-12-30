import { ReleaseMetadata } from '../types';
import { encodeUtf8, normalizeIsrc } from './metadataEncoder';

const textEncoder = { encode: encodeUtf8 };

// --- CRC-8 (poly 0x07) & CRC-16 (poly 0x8005) per RFC 9639 FLAC Spec ---

const CRC8_TABLE = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let b = 0; b < 8; b++) {
    c = (c & 0x80) ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
  }
  CRC8_TABLE[i] = c;
}

function crc8(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let c = 0;
  for (let i = start; i < end; i++) {
    c = CRC8_TABLE[(c ^ bytes[i]) & 0xff];
  }
  return c;
}

const CRC16_TABLE = new Uint16Array(256);
for (let i = 0; i < 256; i++) {
  let c = i << 8;
  for (let b = 0; b < 8; b++) {
    c = (c & 0x8000) ? ((c << 1) ^ 0x8005) & 0xffff : (c << 1) & 0xffff;
  }
  CRC16_TABLE[i] = c;
}

function crc16(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let c = 0;
  for (let i = start; i < end; i++) {
    c = ((c << 8) ^ CRC16_TABLE[((c >>> 8) ^ bytes[i]) & 0xff]) & 0xffff;
  }
  return c;
}

// --- RFC 1321 MD5 for FLAC STREAMINFO PCM Integrity Checksum ---

function md5Bytes(data: Uint8Array): Uint8Array {
  const s = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }

  const origLen = data.length;
  const padLen = ((origLen + 8) >>> 6) * 64 + 64;
  const msg = new Uint8Array(padLen);
  msg.set(data);
  msg[origLen] = 0x80;
  const view = new DataView(msg.buffer);
  const bitLenLo = (origLen * 8) >>> 0;
  const bitLenHi = Math.floor((origLen * 8) / 0x100000000) >>> 0;
  view.setUint32(padLen - 8, bitLenLo, true);
  view.setUint32(padLen - 4, bitLenHi, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  const M = new Uint32Array(16);
  for (let offset = 0; offset < padLen; offset += 64) {
    for (let j = 0; j < 16; j++) {
      M[j] = view.getUint32(offset + j * 4, true);
    }
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F = 0;
      let g = 0;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) & 15;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) & 15;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) & 15;
      }
      const temp = D;
      D = C;
      C = B;
      const sum = (A + F + K[i] + M[g]) >>> 0;
      const rot = ((sum << s[i]) | (sum >>> (32 - s[i]))) >>> 0;
      B = (B + rot) >>> 0;
      A = temp;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const ov = new DataView(out.buffer);
  ov.setUint32(0, a0, true);
  ov.setUint32(4, b0, true);
  ov.setUint32(8, c0, true);
  ov.setUint32(12, d0, true);
  return out;
}

// --- Bitstream Writer ---

class BitWriter {
  private buf: Uint8Array;
  private bytePos = 0;
  private bitBuf = 0;
  private bitCount = 0;

  constructor(initialCapacity = 16384) {
    this.buf = new Uint8Array(initialCapacity);
  }

  private ensureCapacity(extraBytes: number): void {
    if (this.bytePos + extraBytes <= this.buf.length) return;
    const next = new Uint8Array(Math.max(this.buf.length * 2, this.bytePos + extraBytes + 4096));
    next.set(this.buf.subarray(0, this.bytePos));
    this.buf = next;
  }

  writeBits(val: number, count: number): void {
    if (count <= 0) return;
    let remaining = count;
    while (remaining > 0) {
      const take = Math.min(remaining, 24 - this.bitCount);
      const shift = remaining - take;
      const mask = take === 32 ? 0xffffffff : (1 << take) - 1;
      const chunk = (val >>> shift) & mask;
      this.bitBuf = (this.bitBuf << take) | chunk;
      this.bitCount += take;
      remaining -= take;

      while (this.bitCount >= 8) {
        this.ensureCapacity(1);
        this.bitCount -= 8;
        this.buf[this.bytePos++] = (this.bitBuf >>> this.bitCount) & 0xff;
      }
      this.bitBuf &= (1 << this.bitCount) - 1;
    }
  }

  writeSignedBits(val: number, bits: number): void {
    // Two's complement representation in `bits` bits (bits <= 25)
    const mask = (1 << bits) - 1;
    this.writeBits(val & mask, bits);
  }

  writeUnary(q: number): void {
    // q zero bits followed by a single 1 bit
    let rem = q;
    while (rem >= 16) {
      this.writeBits(0, 16);
      rem -= 16;
    }
    if (rem > 0) this.writeBits(0, rem);
    this.writeBits(1, 1);
  }

  alignToByte(): void {
    if (this.bitCount > 0) {
      this.writeBits(0, 8 - this.bitCount);
    }
  }

  writeByte(b: number): void {
    this.ensureCapacity(1);
    this.buf[this.bytePos++] = b & 0xff;
  }

  writeBytes(bytes: Uint8Array): void {
    this.ensureCapacity(bytes.length);
    this.buf.set(bytes, this.bytePos);
    this.bytePos += bytes.length;
  }

  getLength(): number {
    return this.bytePos;
  }

  toUint8Array(): Uint8Array {
    return this.buf.slice(0, this.bytePos);
  }

  getInternalSlice(start: number, end: number): Uint8Array {
    return this.buf.subarray(start, end);
  }
}

function encodeUtf8FrameNumber(n: number): Uint8Array {
  if (n < 0x80) return new Uint8Array([n]);
  if (n < 0x800) return new Uint8Array([0xc0 | (n >>> 6), 0x80 | (n & 0x3f)]);
  if (n < 0x10000) {
    return new Uint8Array([
      0xe0 | (n >>> 12),
      0x80 | ((n >>> 6) & 0x3f),
      0x80 | (n & 0x3f),
    ]);
  }
  return new Uint8Array([
    0xf0 | (n >>> 18),
    0x80 | ((n >>> 12) & 0x3f),
    0x80 | ((n >>> 6) & 0x3f),
    0x80 | (n & 0x3f),
  ]);
}

function makeMetadataBlock(type: number, isLast: boolean, payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + payload.length);
  out[0] = (isLast ? 0x80 : 0) | (type & 0x7f);
  out[1] = (payload.length >>> 16) & 0xff;
  out[2] = (payload.length >>> 8) & 0xff;
  out[3] = payload.length & 0xff;
  out.set(payload, 4);
  return out;
}

function buildVorbisCommentPayload(meta?: ReleaseMetadata | null): Uint8Array {
  const vendor = textEncoder.encode('Afromaster Studio DSP');
  const comments: Uint8Array[] = [];
  const addTag = (key: string, val?: string) => {
    const trimmed = (val || '').trim();
    if (!trimmed) return;
    comments.push(textEncoder.encode(`${key}=${trimmed}`));
  };

  if (meta) {
    addTag('TITLE', meta.title);
    addTag('ARTIST', meta.artist);
    addTag('ALBUM', meta.album);
    addTag('PRODUCER', meta.producer);
    const isrc = normalizeIsrc(meta.isrc || '');
    if (isrc) addTag('ISRC', isrc);
    addTag('DATE', meta.year);
    addTag('GENRE', meta.genre);
  }
  addTag('ENCODER', 'Afromaster Studio DSP');

  let total = 4 + vendor.length + 4;
  for (const c of comments) total += 4 + c.length;

  const buf = new Uint8Array(total);
  const view = new DataView(buf.buffer);
  let pos = 0;
  view.setUint32(pos, vendor.length, true);
  pos += 4;
  buf.set(vendor, pos);
  pos += vendor.length;
  view.setUint32(pos, comments.length, true);
  pos += 4;
  for (const c of comments) {
    view.setUint32(pos, c.length, true);
    pos += 4;
    buf.set(c, pos);
    pos += c.length;
  }
  return buf;
}

function buildFlacPicturePayload(imageBytes: Uint8Array, mime = 'image/jpeg'): Uint8Array {
  const mimeBytes = textEncoder.encode(mime);
  const descBytes = textEncoder.encode('Front Cover');
  const total = 4 + 4 + mimeBytes.length + 4 + descBytes.length + 16 + 4 + imageBytes.length;
  const buf = new Uint8Array(total);
  const view = new DataView(buf.buffer);
  let p = 0;
  view.setUint32(p, 3, false); // Picture type 3 = Cover (front)
  p += 4;
  view.setUint32(p, mimeBytes.length, false);
  p += 4;
  buf.set(mimeBytes, p);
  p += mimeBytes.length;
  view.setUint32(p, descBytes.length, false);
  p += 4;
  buf.set(descBytes, p);
  p += descBytes.length;
  // Width, Height, Color Depth, Indexed Colors (0 = decoder inspects image header)
  p += 16;
  view.setUint32(p, imageBytes.length, false);
  p += 4;
  buf.set(imageBytes, p);
  return buf;
}

function computeFixedResiduals(samples: Int32Array, order: number): Int32Array {
  const n = samples.length;
  const res = new Int32Array(n - order);
  if (order === 0) {
    res.set(samples);
  } else if (order === 1) {
    for (let i = 1; i < n; i++) res[i - 1] = samples[i] - samples[i - 1];
  } else if (order === 2) {
    for (let i = 2; i < n; i++) res[i - 2] = samples[i] - 2 * samples[i - 1] + samples[i - 2];
  } else if (order === 3) {
    for (let i = 3; i < n; i++) {
      res[i - 3] = samples[i] - 3 * samples[i - 1] + 3 * samples[i - 2] - samples[i - 3];
    }
  } else {
    for (let i = 4; i < n; i++) {
      res[i - 4] =
        samples[i] - 4 * samples[i - 1] + 6 * samples[i - 2] - 4 * samples[i - 3] + samples[i - 4];
    }
  }
  return res;
}

function encodeSubframe(writer: BitWriter, samples: Int32Array, bps: number): void {
  const n = samples.length;

  // Check if all samples are identical (SUBFRAME_CONSTANT)
  let allSame = true;
  const first = samples[0];
  for (let i = 1; i < n; i++) {
    if (samples[i] !== first) {
      allSame = false;
      break;
    }
  }
  if (allSame) {
    writer.writeBits(0, 1); // zero pad
    writer.writeBits(0b000000, 6); // CONSTANT
    writer.writeBits(0, 1); // no wasted bits
    writer.writeSignedBits(first, bps);
    return;
  }

  // Evaluate Fixed Predictor orders 0..3 with Rice coding vs Verbatim
  const verbatimBits = n * bps;
  let bestOrder = -1;
  let bestRiceParam = 0;
  let bestBits = verbatimBits;
  let bestResiduals: Int32Array | null = null;

  const maxOrder = Math.min(3, n - 1);
  for (let order = 0; order <= maxOrder; order++) {
    const res = computeFixedResiduals(samples, order);
    let absSum = 0;
    let maxFolded = 0;
    for (let i = 0; i < res.length; i++) {
      const r = res[i];
      const folded = r >= 0 ? r * 2 : -r * 2 - 1;
      absSum += folded;
      if (folded > maxFolded) maxFolded = folded;
    }

    // Optimal Rice parameter k ≈ floor(log2(mean_folded))
    const mean = absSum / Math.max(1, res.length);
    const k = Math.max(0, Math.min(14, Math.floor(Math.log2(Math.max(1, mean * 0.69)))));

    // Ensure worst-case unary run stays compact
    if ((maxFolded >>> k) > 2048) continue;

    let totalBits = order * bps + 2 + 4 + 4;
    for (let i = 0; i < res.length; i++) {
      const r = res[i];
      const folded = r >= 0 ? r * 2 : -r * 2 - 1;
      totalBits += (folded >>> k) + 1 + k;
    }

    if (totalBits < bestBits) {
      bestBits = totalBits;
      bestOrder = order;
      bestRiceParam = k;
      bestResiduals = res;
    }
  }

  if (bestOrder >= 0 && bestResiduals) {
    writer.writeBits(0, 1); // zero pad
    writer.writeBits(0b001000 | bestOrder, 6); // SUBFRAME_FIXED
    writer.writeBits(0, 1); // no wasted bits

    for (let i = 0; i < bestOrder; i++) {
      writer.writeSignedBits(samples[i], bps);
    }

    // Residual coding: 00 = 4-bit Rice parameter, partitionOrder = 0 (1 partition)
    writer.writeBits(0b00, 2);
    writer.writeBits(0, 4);
    writer.writeBits(bestRiceParam, 4);

    const k = bestRiceParam;
    const lsbMask = (1 << k) - 1;
    for (let i = 0; i < bestResiduals.length; i++) {
      const r = bestResiduals[i];
      const folded = r >= 0 ? r * 2 : -r * 2 - 1;
      const q = folded >>> k;
      writer.writeUnary(q);
      if (k > 0) {
        writer.writeBits(folded & lsbMask, k);
      }
    }
  } else {
    // SUBFRAME_VERBATIM (100% lossless fallback)
    writer.writeBits(0, 1);
    writer.writeBits(0b000001, 6);
    writer.writeBits(0, 1);
    for (let i = 0; i < n; i++) {
      writer.writeSignedBits(samples[i], bps);
    }
  }
}

/**
 * Encodes an AudioBuffer to spec-compliant RFC 9639 Lossless FLAC (16-bit or 24-bit)
 * with embedded VORBIS_COMMENT tags (Title, Artist, Album, Producer, ISRC),
 * optional METADATA_BLOCK_PICTURE cover art, Rice-coded Fixed predictors,
 * CRC-8/CRC-16 frame integrity checks, and RFC 1321 PCM MD5 checksum.
 */
export function encodeFLAC(
  buffer: AudioBuffer,
  bitDepth: 16 | 24 = 24,
  metadata?: ReleaseMetadata | null
): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const totalSamples = buffer.length;
  const blockSize = 4096;
  const bytesPerSample = bitDepth / 8;

  // Quantize Float32 channels into signed Int32 PCM & build interleaved little-endian bytes for MD5
  const chData: Int32Array[] = [];
  const scalePos = bitDepth === 16 ? 0x7fff : 0x7fffff;
  const scaleNeg = bitDepth === 16 ? 0x8000 : 0x800000;
  const lsb = 1 / scaleNeg;

  for (let ch = 0; ch < numChannels; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = new Int32Array(totalSamples);
    for (let i = 0; i < totalSamples; i++) {
      const s = bitDepth === 16 ? src[i] + (Math.random() - Math.random()) * lsb : src[i];
      const clamped = Math.max(-1, Math.min(1, s));
      dst[i] = clamped < 0 ? Math.round(clamped * scaleNeg) : Math.round(clamped * scalePos);
    }
    chData.push(dst);
  }

  // Interleaved signed PCM bytes for STREAMINFO MD5
  const pcmForMd5 = new Uint8Array(totalSamples * numChannels * bytesPerSample);
  let mp = 0;
  for (let i = 0; i < totalSamples; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const v = chData[ch][i];
      pcmForMd5[mp++] = v & 0xff;
      pcmForMd5[mp++] = (v >> 8) & 0xff;
      if (bitDepth === 24) {
        pcmForMd5[mp++] = (v >> 16) & 0xff;
      }
    }
  }
  const pcmMd5 = md5Bytes(pcmForMd5);

  // Build STREAMINFO (34 bytes)
  const streamInfo = new Uint8Array(34);
  const siView = new DataView(streamInfo.buffer);
  const headerBlockSize = Math.min(blockSize, Math.max(16, totalSamples));
  siView.setUint16(0, headerBlockSize, false);
  siView.setUint16(2, headerBlockSize, false);
  // minFrameSize (3B) = 0, maxFrameSize (3B) = 0 (unknown, allowed by spec)
  // Bytes 10..17: sampleRate (20b) | (channels-1) (3b) | (bps-1) (5b) | totalSamples (36b)
  const srHi = (sampleRate >>> 12) & 0xff;
  const srMid = (sampleRate >>> 4) & 0xff;
  const srLo = sampleRate & 0x0f;
  const chBits = (numChannels - 1) & 0x07;
  const bpsBits = (bitDepth - 1) & 0x1f;
  const tsHi4 = Math.floor(totalSamples / 0x100000000) & 0x0f;
  const tsLo32 = totalSamples >>> 0;

  streamInfo[10] = srHi;
  streamInfo[11] = srMid;
  streamInfo[12] = (srLo << 4) | (chBits << 1) | ((bpsBits >>> 4) & 0x01);
  streamInfo[13] = ((bpsBits & 0x0f) << 4) | tsHi4;
  siView.setUint32(14, tsLo32, false);
  streamInfo.set(pcmMd5, 18);

  const hasCover = Boolean(metadata?.coverArtBytes && metadata.coverArtBytes.length > 0);
  const vorbisPayload = buildVorbisCommentPayload(metadata);
  const picturePayload =
    hasCover && metadata?.coverArtBytes
      ? buildFlacPicturePayload(metadata.coverArtBytes, metadata.coverArtMime || 'image/jpeg')
      : null;

  const chunks: BlobPart[] = [
    textEncoder.encode('fLaC'),
    new Uint8Array(makeMetadataBlock(0, false, streamInfo)),
    new Uint8Array(makeMetadataBlock(4, !picturePayload, vorbisPayload)),
  ];
  if (picturePayload) {
    chunks.push(new Uint8Array(makeMetadataBlock(6, true, picturePayload)));
  }

  // Sample rate header code
  let srCode = 0b1110; // 16-bit tens of Hz fallback
  if (sampleRate === 44100) srCode = 0b1001;
  else if (sampleRate === 48000) srCode = 0b1010;
  else if (sampleRate === 96000) srCode = 0b1011;

  const bpsCode = bitDepth === 16 ? 0b100 : 0b110;
  const chAssign = numChannels === 1 ? 0b0000 : 0b0001;

  // Encode audio frames
  let frameIndex = 0;
  for (let offset = 0; offset < totalSamples; offset += blockSize) {
    const curBlockSize = Math.min(blockSize, totalSamples - offset);
    const writer = new BitWriter(curBlockSize * numChannels * bytesPerSample + 64);

    // Frame Header: Sync (14b = 0x3FFE) + reserved (0) + blocking strategy (0 = fixed)
    writer.writeBits(0xfff8, 16);

    const bsCode = curBlockSize === 4096 ? 0b1100 : 0b0111; // 0b0111 = 16-bit (blockSize - 1)
    writer.writeBits(bsCode, 4);
    writer.writeBits(srCode, 4);
    writer.writeBits(chAssign, 4);
    writer.writeBits(bpsCode, 3);
    writer.writeBits(0, 1); // reserved

    writer.writeBytes(encodeUtf8FrameNumber(frameIndex));

    if (bsCode === 0b0111) {
      writer.writeBits(curBlockSize - 1, 16);
    }
    if (srCode === 0b1110) {
      writer.writeBits(Math.round(sampleRate / 10), 16);
    }

    const headerEnd = writer.getLength();
    const headerCrc = crc8(writer.getInternalSlice(0, headerEnd));
    writer.writeByte(headerCrc);

    // Encode each channel subframe
    for (let ch = 0; ch < numChannels; ch++) {
      const subSlice = chData[ch].subarray(offset, offset + curBlockSize);
      encodeSubframe(writer, subSlice, bitDepth);
    }

    writer.alignToByte();
    const frameEnd = writer.getLength();
    const frameCrc = crc16(writer.getInternalSlice(0, frameEnd));
    writer.writeBits(frameCrc, 16);

    chunks.push(new Uint8Array(writer.toUint8Array()));
    frameIndex++;
  }

  return new Blob(chunks, { type: 'audio/flac' });
}
