import { Mp3Encoder } from '@breezystack/lamejs';
import { ReleaseMetadata } from '../types';
import { resampleAudioBuffer } from '../services/resamplerService';
import { buildId3v23Tag, hasAnyMetadata } from './metadataEncoder';

function floatToInt16Dithered(src: Float32Array): Int16Array {
  const out = new Int16Array(src.length);
  const lsb = 1 / 32768;
  for (let i = 0; i < src.length; i++) {
    const dither = (Math.random() - Math.random()) * lsb;
    const clamped = Math.max(-1, Math.min(1, src[i] + dither));
    out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }
  return out;
}

/**
 * Encodes an AudioBuffer to 320 kbps CBR MP3 using LAME (`@breezystack/lamejs`),
 * prepending full ID3v2.3 metadata (Title, Artist, Album, Producer, ISRC, and Cover Art).
 * Automatically resamples >48 kHz buffers to 48 kHz to comply with MPEG-1 Layer III.
 */
export function encodeMP3(
  buffer: AudioBuffer,
  kbps = 320,
  metadata?: ReleaseMetadata | null
): Blob {
  // MPEG-1 Layer III supports up to 48 kHz
  const workingBuffer =
    buffer.sampleRate > 48000 ? resampleAudioBuffer(buffer, 48000) : buffer;

  const numChannels = Math.min(2, workingBuffer.numberOfChannels);
  const sampleRate = workingBuffer.sampleRate;
  const encoder = new Mp3Encoder(numChannels, sampleRate, kbps);

  const left16 = floatToInt16Dithered(workingBuffer.getChannelData(0));
  const right16 =
    numChannels > 1
      ? floatToInt16Dithered(workingBuffer.getChannelData(1))
      : left16;

  const mp3Chunks: BlobPart[] = [];

  if (hasAnyMetadata(metadata) && metadata) {
    const id3Tag = buildId3v23Tag(metadata);
    if (id3Tag.length > 0) {
      mp3Chunks.push(new Uint8Array(id3Tag));
    }
  }

  const blockSize = 1152;
  for (let i = 0; i < left16.length; i += blockSize) {
    const lChunk = left16.subarray(i, i + blockSize);
    const rChunk = right16.subarray(i, i + blockSize);
    const encoded =
      numChannels === 2
        ? encoder.encodeBuffer(lChunk, rChunk)
        : encoder.encodeBuffer(lChunk);
    if (encoded.length > 0) {
      mp3Chunks.push(new Uint8Array(encoded));
    }
  }

  const flush = encoder.flush();
  if (flush.length > 0) {
    mp3Chunks.push(new Uint8Array(flush));
  }

  return new Blob(mp3Chunks, { type: 'audio/mpeg' });
}
