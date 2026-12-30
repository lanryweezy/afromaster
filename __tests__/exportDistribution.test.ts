import { encodeWAV } from '../utils/wavEncoder';
import { encodeMP3 } from '../utils/mp3Encoder';
import { encodeFLAC } from '../utils/flacEncoder';
import { encodeUtf8, formatIsrc, isValidIsrc } from '../utils/metadataEncoder';
import { createZipBlob, crc32 } from '../utils/zipBuilder';
import {
  extractPromoSnippetBuffer,
  resampleAudioBuffer,
} from '../services/resamplerService';
import { ReleaseMetadata } from '../types';

function makeMockAudioBuffer(channels: Float32Array[], sampleRate = 44100): AudioBuffer {
  const length = channels[0].length;
  return {
    sampleRate,
    length,
    duration: length / sampleRate,
    numberOfChannels: channels.length,
    getChannelData: (c: number) => channels[c],
    copyFromChannel: (dest: Float32Array, c: number, start = 0) => {
      dest.set(channels[c].subarray(start, start + dest.length));
    },
    copyToChannel: (src: Float32Array, c: number, start = 0) => {
      channels[c].set(src, start);
    },
  } as unknown as AudioBuffer;
}

function sine(freq: number, amp: number, sec: number, fs = 44100): Float32Array {
  const len = Math.floor(sec * fs);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = amp * Math.sin((2 * Math.PI * freq * i) / fs);
  }
  return out;
}

async function blobToUint8(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

function findAscii(bytes: Uint8Array, needle: string): number {
  const target = encodeUtf8(needle);
  outer: for (let i = 0; i <= bytes.length - target.length; i++) {
    for (let j = 0; j < target.length; j++) {
      if (bytes[i + j] !== target[j]) continue outer;
    }
    return i;
  }
  return -1;
}

const SAMPLE_META: ReleaseMetadata = {
  title: 'Lagos Bounce',
  artist: 'Lanry Weezy',
  album: 'Victoria Island EP',
  producer: 'Afromaster Lab',
  isrc: 'NG-AF1-26-00001',
  year: '2026',
  genre: 'Afrobeats',
  coverArtBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]),
  coverArtMime: 'image/jpeg',
};

describe('Section D: Distribution Formats, Metadata, Sinc Resampler, Album ZIP & Promo Snippet', () => {
  it('validates and formats 12-character ISRC codes accurately', () => {
    expect(formatIsrc('ngaf12600001')).toBe('NG-AF1-26-00001');
    expect(isValidIsrc('NG-AF1-26-00001')).toBe(true);
    expect(isValidIsrc('')).toBe(true);
    expect(isValidIsrc('BAD-ISRC')).toBe(false);
  });

  it('converts sample rates cleanly (44.1 -> 48 kHz and 44.1 -> 96 kHz) with windowed-sinc anti-imaging', () => {
    const src = makeMockAudioBuffer([sine(440, 0.5, 0.25, 44100), sine(440, 0.5, 0.25, 44100)], 44100);
    const out48 = resampleAudioBuffer(src, 48000);
    expect(out48.sampleRate).toBe(48000);
    expect(out48.length).toBeCloseTo(Math.round(src.length * (48000 / 44100)), -1);

    const out96 = resampleAudioBuffer(src, 96000);
    expect(out96.sampleRate).toBe(96000);
    expect(out96.length).toBeCloseTo(Math.round(src.length * (96000 / 44100)), -1);
    expect(Number.isFinite(out96.getChannelData(0)[1000])).toBe(true);
  });

  it('embeds BWF bext, RIFF LIST/INFO, ISRC, and ID3v2.3 Cover Art chunks into WAV exports', async () => {
    const buf = makeMockAudioBuffer([sine(440, 0.3, 0.1, 44100), sine(440, 0.3, 0.1, 44100)], 44100);
    const taggedWav = encodeWAV(buf, 24, SAMPLE_META);
    const bytes = await blobToUint8(taggedWav);

    expect(findAscii(bytes, 'RIFF')).toBe(0);
    expect(findAscii(bytes, 'WAVE')).toBe(8);
    expect(findAscii(bytes, 'bext')).toBeGreaterThan(44);
    expect(findAscii(bytes, 'LIST')).toBeGreaterThan(44);
    expect(findAscii(bytes, 'NGAF12600001')).toBeGreaterThan(44);
    expect(findAscii(bytes, 'id3 ')).toBeGreaterThan(44);
    expect(findAscii(bytes, 'TSRC')).toBeGreaterThan(44);
    expect(findAscii(bytes, 'APIC')).toBeGreaterThan(44);
  });

  it('encodes 320 kbps CBR MP3 with ID3v2.3 ISRC & Cover Art header and MPEG sync frames', async () => {
    const buf = makeMockAudioBuffer([sine(440, 0.35, 0.2, 44100), sine(440, 0.35, 0.2, 44100)], 44100);
    const mp3Blob = encodeMP3(buf, 320, SAMPLE_META);
    const bytes = await blobToUint8(mp3Blob);

    // Must begin with ID3v2.3 header
    expect(findAscii(bytes, 'ID3')).toBe(0);
    expect(bytes[3]).toBe(3); // ID3v2.3
    expect(findAscii(bytes, 'TSRC')).toBeGreaterThan(10);
    expect(findAscii(bytes, 'APIC')).toBeGreaterThan(10);

    // Must contain valid MPEG-1 Layer III frame sync (0xFF 0xFB)
    let foundMpegSync = false;
    for (let i = 10; i < bytes.length - 1; i++) {
      if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) {
        foundMpegSync = true;
        break;
      }
    }
    expect(foundMpegSync).toBe(true);
  });

  it('encodes spec-compliant lossless FLAC with STREAMINFO, VORBIS_COMMENT, PICTURE & compressed frames', async () => {
    const buf = makeMockAudioBuffer([sine(440, 0.35, 0.25, 44100), sine(440, 0.35, 0.25, 44100)], 44100);
    const flacBlob = encodeFLAC(buf, 24, SAMPLE_META);
    const bytes = await blobToUint8(flacBlob);

    expect(findAscii(bytes, 'fLaC')).toBe(0);
    expect(findAscii(bytes, 'TITLE=Lagos Bounce')).toBeGreaterThan(4);
    expect(findAscii(bytes, 'ISRC=NGAF12600001')).toBeGreaterThan(4);
    expect(findAscii(bytes, 'image/jpeg')).toBeGreaterThan(4);

    // Fixed predictor + Rice coding should compress a smooth sine wave well below raw 24-bit PCM size
    const rawPcmBytes = buf.length * 2 * 3;
    expect(bytes.length).toBeLessThan(rawPcmBytes * 0.85);
  });

  it('bundles multi-track Album ZIP archives with valid PKZIP signatures and CRC-32', async () => {
    expect(crc32(encodeUtf8('123456789'))).toBe(0xcbf43926);

    const zipBlob = await createZipBlob([
      { filename: '01_Track_One.wav', data: new Uint8Array([1, 2, 3, 4, 5, 6]) },
      { filename: 'Reports/01_Report.txt', data: 'Afromaster Technical Report' },
    ]);
    const bytes = await blobToUint8(zipBlob);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    // Local file header PK\x03\x04
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // EOCD signature PK\x05\x06 at end - 22
    expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
    // Entry count = 2
    expect(view.getUint16(bytes.length - 12, true)).toBe(2);
    expect(findAscii(bytes, '01_Track_One.wav')).toBeGreaterThan(0);
    expect(findAscii(bytes, 'Reports/01_Report.txt')).toBeGreaterThan(0);
  });

  it('extracts a faded 30-second peak chorus promo snippet cleanly', () => {
    const fs = 1000;
    const len = fs * 60;
    const data = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / fs;
      const amp = t >= 15 && t <= 45 ? 0.7 : 0.1;
      data[i] = amp * Math.sin(2 * Math.PI * 120 * t);
    }
    const buf = makeMockAudioBuffer([data, data], fs);
    const { buffer: snippet } = extractPromoSnippetBuffer(buf, 30);

    expect(snippet.duration).toBeCloseTo(30, 1);
    expect(Math.abs(snippet.getChannelData(0)[0])).toBeLessThan(0.01);
    expect(Math.abs(snippet.getChannelData(0)[snippet.length - 1])).toBeLessThan(0.01);
  });
});
