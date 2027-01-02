import { createAudioBufferFromChannels } from './audioProcessingService';
import { resampleAudioBuffer } from './resamplerService';

export const MAX_UPLOAD_BYTES = 350 * 1024 * 1024; // 350 MB (supports 10+ min 24-bit studio WAVs)
export const MAX_DURATION_SEC = 45 * 60; // 45 min max (DJ & gospel live mixes)

export interface DecodedAudioRecoveryReport {
  containerFormat: string;
  originalSampleRate: number;
  finalSampleRate: number;
  originalChannels: number;
  wasMonoUpmixed: boolean;
  wasDownsampledForMemory: boolean;
  dcOffsetRemoved: boolean;
  nanSamplesRepaired: number;
  hadClippedPeaks: boolean;
  clippedSampleCount: number;
  isLongMix: boolean;
  usedFallbackDecoder: boolean;
  notes: string[];
}

export interface SafeDecodeResult {
  buffer: AudioBuffer;
  report: DecodedAudioRecoveryReport;
}

export interface SafeDecodeOptions {
  maxBytes?: number;
  isConstrainedDevice?: boolean;
  onStatus?: (message: string) => void;
}

function isLowMemoryDevice(override?: boolean): boolean {
  if (typeof override === 'boolean') return override;
  if (typeof navigator === 'undefined') return false;
  const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
  return isMobile || (typeof mem === 'number' && mem <= 4);
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  const end = Math.min(bytes.length, offset + length);
  for (let i = offset; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

/**
 * Inspects container magic bytes so misnamed WhatsApp exports (e.g. .ogg/.opus saved as .m4a or vice-versa)
 * are detected accurately regardless of filename extension.
 */
export function detectAudioContainer(bytes: Uint8Array, fileName = ''): string {
  if (bytes.length >= 12) {
    const head4 = readAscii(bytes, 0, 4);
    const box4 = readAscii(bytes, 4, 4);
    const wave4 = readAscii(bytes, 8, 4);
    if (head4 === 'RIFF' && wave4 === 'WAVE') return 'wav';
    if (head4 === 'RF64' && wave4 === 'WAVE') return 'wav';
    if (head4 === 'fLaC') return 'flac';
    if (head4 === 'OggS') return 'ogg';
    if (head4 === 'FORM' && (wave4 === 'AIFF' || wave4 === 'AIFC')) return 'aiff';
    if (box4 === 'ftyp') return 'm4a';
    if (head4.startsWith('ID3')) return 'mp3';
    if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
      return 'webm';
    }
    if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return 'mp3';
  }
  const ext = fileName.toLowerCase().split('.').pop() || '';
  if (['wav', 'mp3', 'flac', 'aiff', 'aif', 'm4a', 'mp4', 'aac', 'ogg', 'opus', 'oga', 'webm', '3gp'].includes(ext)) {
    return ext === 'opus' || ext === 'oga' ? 'ogg' : ext === 'mp4' || ext === '3gp' ? 'm4a' : ext;
  }
  return 'unknown';
}

/**
 * Scans the first 64 KB for a valid container signature ('OggS', 'ftyp', 'RIFF', 'fLaC')
 * to auto-recover WhatsApp forwarded voice notes or bounces with stray prefix/ID3 garbage.
 */
export function trimContainerPrefixGarbage(raw: ArrayBuffer): ArrayBuffer | null {
  const bytes = new Uint8Array(raw);
  const scanLimit = Math.min(bytes.length - 12, 65536);
  if (scanLimit <= 4) return null;

  for (let i = 1; i < scanLimit; i++) {
    // OggS container
    if (
      bytes[i] === 0x4f &&
      bytes[i + 1] === 0x67 &&
      bytes[i + 2] === 0x67 &&
      bytes[i + 3] === 0x53
    ) {
      return raw.slice(i);
    }
    // MP4 / M4A ftyp atom (4 bytes size precede 'ftyp')
    if (
      i >= 4 &&
      bytes[i] === 0x66 &&
      bytes[i + 1] === 0x74 &&
      bytes[i + 2] === 0x79 &&
      bytes[i + 3] === 0x70
    ) {
      return raw.slice(i - 4);
    }
    // RIFF WAVE
    if (
      bytes[i] === 0x52 &&
      bytes[i + 1] === 0x49 &&
      bytes[i + 2] === 0x46 &&
      bytes[i + 3] === 0x46 &&
      bytes[i + 8] === 0x57 &&
      bytes[i + 9] === 0x41 &&
      bytes[i + 10] === 0x56 &&
      bytes[i + 11] === 0x45
    ) {
      return raw.slice(i);
    }
  }
  return null;
}

/**
 * Pure-JS fallback PCM/Float WAV parser for studio exports with malformed RIFF sizes,
 * extra BWF/JUNK/LIST chunks, 24-bit integer, 32-bit float, or WAVE_FORMAT_EXTENSIBLE headers
 * that mobile Safari / Chrome WebAudio occasionally refuse.
 */
export function parseWavBufferFallback(raw: ArrayBuffer): AudioBuffer | null {
  if (raw.byteLength < 44) return null;
  const view = new DataView(raw);
  const bytes = new Uint8Array(raw);
  const riff = readAscii(bytes, 0, 4);
  const wave = readAscii(bytes, 8, 4);
  if ((riff !== 'RIFF' && riff !== 'RF64') || wave !== 'WAVE') return null;

  let offset = 12;
  let audioFormat = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataByteLength = 0;

  while (offset + 8 <= raw.byteLength) {
    const chunkId = readAscii(bytes, offset, 4);
    let chunkSize = view.getUint32(offset + 4, true);
    const bodyStart = offset + 8;

    if (chunkId === 'fmt ' && bodyStart + 16 <= raw.byteLength) {
      audioFormat = view.getUint16(bodyStart, true);
      numChannels = view.getUint16(bodyStart + 2, true);
      sampleRate = view.getUint32(bodyStart + 4, true);
      bitsPerSample = view.getUint16(bodyStart + 14, true);

      // WAVE_FORMAT_EXTENSIBLE (0xFFFE): inspect SubFormat GUID first 2 bytes
      if (audioFormat === 0xfffe && chunkSize >= 40 && bodyStart + 26 <= raw.byteLength) {
        audioFormat = view.getUint16(bodyStart + 24, true);
      }
    } else if (chunkId === 'data') {
      dataOffset = bodyStart;
      // Guard against truncated or 0xFFFFFFFF streaming WAV data sizes
      const remaining = raw.byteLength - bodyStart;
      dataByteLength =
        chunkSize === 0 || chunkSize === 0xffffffff || chunkSize > remaining
          ? remaining
          : chunkSize;
      break;
    }

    if (chunkSize === 0 && chunkId !== 'data') {
      offset += 8;
    } else {
      // RIFF chunks are word-aligned (even byte boundary)
      offset = bodyStart + chunkSize + (chunkSize % 2);
    }
  }

  if (
    dataOffset < 0 ||
    dataByteLength <= 0 ||
    numChannels < 1 ||
    numChannels > 8 ||
    sampleRate < 8000 ||
    sampleRate > 384000
  ) {
    return null;
  }

  const isPcm = audioFormat === 1;
  const isFloat = audioFormat === 3;
  if (!isPcm && !isFloat) return null;

  const bytesPerSample = Math.floor(bitsPerSample / 8);
  if (bytesPerSample < 1 || bytesPerSample > 4) return null;

  const frameSize = bytesPerSample * numChannels;
  const frameCount = Math.floor(dataByteLength / frameSize);
  if (frameCount < 16) return null;

  // Fold multi-channel (e.g. 5.1/quad) safely to stereo if > 2 channels
  const outChCount = numChannels === 1 ? 1 : 2;
  const channels: Float32Array[] = Array.from({ length: outChCount }, () => new Float32Array(frameCount));

  let pos = dataOffset;
  for (let i = 0; i < frameCount; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      let sample = 0;
      if (isFloat && bitsPerSample === 32) {
        sample = view.getFloat32(pos, true);
      } else if (isPcm && bitsPerSample === 16) {
        sample = view.getInt16(pos, true) / 32768;
      } else if (isPcm && bitsPerSample === 24) {
        const b0 = bytes[pos];
        const b1 = bytes[pos + 1];
        const b2 = bytes[pos + 2];
        let val = b0 | (b1 << 8) | (b2 << 16);
        if (val & 0x800000) val |= ~0xffffff;
        sample = val / 8388608;
      } else if (isPcm && bitsPerSample === 32) {
        sample = view.getInt32(pos, true) / 2147483648;
      } else if (isPcm && bitsPerSample === 8) {
        sample = (bytes[pos] - 128) / 128;
      }
      pos += bytesPerSample;

      if (ch < outChCount) {
        channels[ch][i] = Number.isFinite(sample) ? sample : 0;
      }
    }
  }

  return createAudioBufferFromChannels(channels, sampleRate);
}

/**
 * Sanitizes and memory-protects any decoded AudioBuffer:
 * - Scrubs NaN/Infinity & constant DC offset
 * - Upmixes mono vocal recordings cleanly into dual-mono stereo (so M/S & stem DSP never crash)
 * - Flags clipped beats for automatic cubic peak recovery
 * - Downsamples high-sample-rate (96/192 kHz) and 10+ minute mixes when RAM budget would risk browser OOM
 */
export function sanitizeAndOptimizeAudioBuffer(
  rawBuffer: AudioBuffer,
  {
    containerFormat = 'unknown',
    usedFallbackDecoder = false,
    isConstrainedDevice,
    onStatus,
  }: {
    containerFormat?: string;
    usedFallbackDecoder?: boolean;
    isConstrainedDevice?: boolean;
    onStatus?: (message: string) => void;
  } = {}
): SafeDecodeResult {
  const notes: string[] = [];
  const originalSampleRate = rawBuffer.sampleRate;
  const originalChannels = rawBuffer.numberOfChannels;
  const duration = rawBuffer.duration;
  const constrained = isLowMemoryDevice(isConstrainedDevice);
  const isLongMix = duration >= 480; // 8+ minutes (covers 10+ min DJ/gospel sets)

  if (!rawBuffer || rawBuffer.length === 0 || duration < 0.5) {
    throw new Error('This file is too short to master. Upload a clip at least 1 second long.');
  }
  if (duration > MAX_DURATION_SEC) {
    throw new Error('This track is longer than 45 minutes. Split long mixes into sections under 45 minutes.');
  }

  // 1. Copy channels cleanly & dual-mono upmix 1-channel vocal bounces
  const len = rawBuffer.length;
  const srcL = rawBuffer.getChannelData(0);
  const wasMonoUpmixed = originalChannels === 1;
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);

  let nanSamplesRepaired = 0;
  let sumL = 0;
  let sumR = 0;
  let peak = 0;
  let clippedSampleCount = 0;

  if (wasMonoUpmixed) {
    for (let i = 0; i < len; i++) {
      let s = srcL[i];
      if (!Number.isFinite(s)) {
        s = 0;
        nanSamplesRepaired++;
      }
      outL[i] = s;
      outR[i] = s;
      sumL += s;
      const a = Math.abs(s);
      if (a > peak) peak = a;
      if (a >= 0.995) clippedSampleCount++;
    }
    sumR = sumL;
    notes.push('Mono vocal recording detected and cleanly formatted for stereo mastering.');
  } else {
    const srcR = rawBuffer.getChannelData(1);
    for (let i = 0; i < len; i++) {
      let l = srcL[i];
      let r = srcR[i];
      if (!Number.isFinite(l)) {
        l = 0;
        nanSamplesRepaired++;
      }
      if (!Number.isFinite(r)) {
        r = 0;
        nanSamplesRepaired++;
      }
      outL[i] = l;
      outR[i] = r;
      sumL += l;
      sumR += r;
      const a = Math.max(Math.abs(l), Math.abs(r));
      if (a > peak) peak = a;
      if (a >= 0.995) clippedSampleCount++;
    }
  }

  // Reject pure digital silence (-80 dBFS or lower)
  const peakDb = peak > 1e-9 ? 20 * Math.log10(peak) : -120;
  if (peakDb <= -80) {
    throw new Error('This file sounds completely silent. Check your export and try again.');
  }

  // 2. Strip constant DC offset (common in cheap USB mics & WhatsApp phone recordings)
  const meanL = sumL / len;
  const meanR = sumR / len;
  let dcOffsetRemoved = false;
  if (Math.abs(meanL) > 0.002 || Math.abs(meanR) > 0.002) {
    for (let i = 0; i < len; i++) {
      outL[i] -= meanL;
      outR[i] -= meanR;
    }
    dcOffsetRemoved = true;
    notes.push('Removed DC offset bias from recording.');
  }

  // 3. Soft-clamp extreme out-of-range float peaks (> +6 dBFS) so downstream filters stay stable
  if (peak > 2.0) {
    const scale = 1.0 / peak;
    for (let i = 0; i < len; i++) {
      outL[i] *= scale;
      outR[i] *= scale;
    }
    notes.push('Normalized extreme floating-point overs to safe headroom.');
  }

  let workingBuffer = createAudioBufferFromChannels([outL, outR], originalSampleRate);
  let wasDownsampledForMemory = false;

  // 4. High sample-rate (88.2 / 96 / 192 kHz) & 10+ minute mix RAM protection
  // 48 kHz stereo Float32 uses ~384 KB/sec; 96 kHz uses ~768 KB/sec.
  // Downsample automatically when sampleRate > 48 kHz on > 3 min tracks or mobile, or > 44.1 kHz on 8+ min mixes.
  if (isLongMix && originalSampleRate > 44100) {
    onStatus?.('Optimizing long mix for smooth browser memory...');
    workingBuffer = resampleAudioBuffer(workingBuffer, 44100, -0.3);
    wasDownsampledForMemory = true;
    notes.push(
      `Long mix (${Math.round(duration / 60)} min) safely optimized from ${(
        originalSampleRate / 1000
      ).toFixed(1)} kHz to 44.1 kHz to prevent browser memory crashes.`
    );
  } else if (
    originalSampleRate > 96000 ||
    (originalSampleRate > 48000 && (constrained || duration > 180))
  ) {
    onStatus?.(`Converting ${(originalSampleRate / 1000).toFixed(1)} kHz studio file to 48 kHz master bus...`);
    workingBuffer = resampleAudioBuffer(workingBuffer, 48000, -0.3);
    wasDownsampledForMemory = true;
    notes.push(
      `High-rate ${(originalSampleRate / 1000).toFixed(
        1
      )} kHz studio audio anti-alias converted to 48 kHz for fast, crash-free mastering.`
    );
  } else if (originalSampleRate < 32000) {
    // WhatsApp voice notes (.ogg/.opus/.m4a) often decode at 16 kHz or 24 kHz; upsample cleanly to 44.1 kHz
    // so mastering crossovers, 10 kHz air shelves, and MP3/WAV exports behave identically to studio audio.
    onStatus?.('Upsampling mobile voice recording to 44.1 kHz studio bus...');
    workingBuffer = resampleAudioBuffer(workingBuffer, 44100, -0.3);
    wasDownsampledForMemory = true;
    notes.push(
      `Mobile recording (${(originalSampleRate / 1000).toFixed(
        1
      )} kHz) cleanly converted to 44.1 kHz studio rate.`
    );
  }

  const hadClippedPeaks = clippedSampleCount > 25 || peak >= 0.995;
  if (hadClippedPeaks) {
    notes.push('Clipped peaks detected; automatic peak recovery will run during mastering.');
  }
  if (isLongMix && !wasDownsampledForMemory) {
    notes.push('Long mix detected; sequential low-memory mastering mode enabled automatically.');
  }

  return {
    buffer: workingBuffer,
    report: {
      containerFormat,
      originalSampleRate,
      finalSampleRate: workingBuffer.sampleRate,
      originalChannels,
      wasMonoUpmixed,
      wasDownsampledForMemory,
      dcOffsetRemoved,
      nanSamplesRepaired,
      hadClippedPeaks,
      clippedSampleCount,
      isLongMix,
      usedFallbackDecoder,
      notes,
    },
  };
}

/**
 * Multi-stage hardened audio decoder for real-world artist uploads:
 * Handles WAV (including malformed BWF/24-bit/32-bit float headers), MP3, FLAC, AIFF,
 * WhatsApp .m4a/.ogg/.opus voice bounces, mono vocals, clipped beats, 96 kHz studio files,
 * and 10+ minute DJ/gospel mixes without crashing mobile or desktop browsers.
 */
export async function decodeAudioFileSafely(
  file: File,
  options: SafeDecodeOptions = {}
): Promise<SafeDecodeResult> {
  const maxBytes = options.maxBytes ?? MAX_UPLOAD_BYTES;
  if (!file || file.size === 0) {
    throw new Error(`"${file?.name || 'This file'}" appears empty (0 bytes).`);
  }
  if (file.size > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`"${file.name}" exceeds the ${mb} MB limit. Export as a 24-bit WAV or MP3 under ${mb} MB.`);
  }

  options.onStatus?.(`Loading ${file.name}...`);
  const rawBuffer = await file.arrayBuffer();
  const bytes = new Uint8Array(rawBuffer);
  const containerFormat = detectAudioContainer(bytes, file.name);

  let decoded: AudioBuffer | null = null;
  let usedFallbackDecoder = false;

  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  // Stage 1: Primary Web Audio decodeAudioData (using .slice(0) so rawBuffer stays undestroyed for fallbacks)
  if (AudioCtx) {
    const ctx = new AudioCtx();
    try {
      decoded = await ctx.decodeAudioData(rawBuffer.slice(0));
    } catch {
      decoded = null;
    } finally {
      ctx.close().catch(() => {});
    }
  }

  // Stage 2: Container prefix garbage recovery (WhatsApp forwarded .ogg/.m4a/.wav with leading junk)
  if (!decoded && AudioCtx) {
    const trimmed = trimContainerPrefixGarbage(rawBuffer);
    if (trimmed) {
      options.onStatus?.(`Recovering ${containerFormat.toUpperCase()} container header...`);
      const ctx = new AudioCtx();
      try {
        decoded = await ctx.decodeAudioData(trimmed.slice(0));
        usedFallbackDecoder = true;
      } catch {
        decoded = null;
      } finally {
        ctx.close().catch(() => {});
      }
    }
  }

  // Stage 3: OfflineAudioContext 48 kHz decode fallback (bypasses hardware sample-rate mismatch on mobile Safari/Android)
  if (!decoded && typeof OfflineAudioContext !== 'undefined') {
    try {
      options.onStatus?.('Trying alternate browser audio decoder...');
      const offline = new OfflineAudioContext(2, 48000, 48000);
      decoded = await offline.decodeAudioData(rawBuffer.slice(0));
      usedFallbackDecoder = true;
    } catch {
      decoded = null;
    }
  }

  // Stage 4: Pure-JS PCM / IEEE Float WAV fallback parser (handles 24-bit/32-bit/BWF/malformed RIFF sizes)
  if (!decoded && (containerFormat === 'wav' || file.name.toLowerCase().endsWith('.wav'))) {
    options.onStatus?.('Recovering WAV header with studio PCM parser...');
    decoded = parseWavBufferFallback(rawBuffer);
    if (decoded) {
      usedFallbackDecoder = true;
    }
  }

  if (!decoded) {
    const isOggOpus =
      containerFormat === 'ogg' || /\.(ogg|opus|oga|amr|3gp)$/i.test(file.name);
    if (isOggOpus) {
      throw new Error(
        `Your browser could not decode this WhatsApp voice note (${file.name}). Open it in Chrome/Android or convert to WAV/MP3/M4A first.`
      );
    }
    throw new Error(
      `Could not read "${file.name}". Upload a valid WAV, FLAC, AIFF, MP3, M4A, or OGG file.`
    );
  }

  return sanitizeAndOptimizeAudioBuffer(decoded, {
    containerFormat,
    usedFallbackDecoder,
    isConstrainedDevice: options.isConstrainedDevice,
    onStatus: options.onStatus,
  });
}
