import { ExportSampleRate } from '../types';
import { createAudioBufferFromChannels } from './audioProcessingService';
import { computeTruePeakLinear } from './audioAnalysisService';
import { detectPeakChorusLoopRegion } from './auditionMonitoringService';

const DB_TO_LIN = (db: number) => Math.pow(10, db / 20);

/**
 * High-precision Windowed-Sinc Sample Rate Converter (44.1 / 48 / 96 kHz).
 * Uses a 31-tap Blackman-windowed band-limited sinc interpolation kernel with
 * automatic anti-aliasing / anti-imaging cutoff and post-resample true-peak ceiling guard.
 */
export function resampleAudioBuffer(
  buffer: AudioBuffer,
  targetSampleRate: ExportSampleRate,
  ceilingDbTp = -0.3
): AudioBuffer {
  const srcRate = buffer.sampleRate;
  if (srcRate === targetSampleRate) {
    return buffer;
  }

  const numCh = Math.min(2, buffer.numberOfChannels);
  const srcLen = buffer.length;
  const ratio = targetSampleRate / srcRate;
  const dstLen = Math.max(1, Math.round(srcLen * ratio));

  // Cutoff normalized to source Nyquist to prevent aliasing (downsampling) & imaging (upsampling)
  const cutoff = Math.min(1.0, ratio) * 0.92;
  const halfTaps = 15; // 31-tap windowed sinc kernel
  const outChannels: Float32Array[] = [];

  for (let ch = 0; ch < numCh; ch++) {
    const src = buffer.getChannelData(ch);
    const dst = new Float32Array(dstLen);

    for (let i = 0; i < dstLen; i++) {
      const srcPos = i / ratio;
      const center = Math.floor(srcPos);
      let acc = 0;
      let norm = 0;

      for (let k = -halfTaps; k <= halfTaps; k++) {
        const idx = center + k;
        if (idx < 0 || idx >= srcLen) continue;
        const x = srcPos - idx;
        const sincArg = Math.PI * cutoff * x;
        const sinc = Math.abs(sincArg) < 1e-8 ? cutoff : (Math.sin(sincArg) / (Math.PI * x));

        // Blackman window over [-halfTaps..+halfTaps]
        const wPos = (x + halfTaps) / (2 * halfTaps);
        if (wPos < 0 || wPos > 1) continue;
        const win =
          0.42 -
          0.5 * Math.cos(2 * Math.PI * wPos) +
          0.08 * Math.cos(4 * Math.PI * wPos);

        const weight = sinc * win;
        acc += src[idx] * weight;
        norm += weight;
      }

      dst[i] = norm > 1e-6 ? acc / norm : 0;
    }

    outChannels.push(dst);
  }

  // Ensure resampling never introduces inter-sample overs past ceiling
  const pair: [Float32Array, Float32Array] =
    outChannels.length > 1 ? [outChannels[0], outChannels[1]] : [outChannels[0], outChannels[0]];
  const tp = computeTruePeakLinear(pair);
  const maxLin = DB_TO_LIN(ceilingDbTp);
  if (tp.truePeak > maxLin) {
    const scale = maxLin / tp.truePeak;
    for (let ch = 0; ch < outChannels.length; ch++) {
      const d = outChannels[ch];
      for (let i = 0; i < d.length; i++) d[i] *= scale;
    }
  }

  return createAudioBufferFromChannels(outChannels, targetSampleRate);
}

/**
 * Extracts a mastered 30-second chorus/drop promo snippet with smooth fade-in/out.
 */
export function extractPromoSnippetBuffer(
  buffer: AudioBuffer,
  snippetSec = 30
): { buffer: AudioBuffer; startSec: number; endSec: number } {
  const fs = buffer.sampleRate;
  const totalDur = buffer.duration;
  const actualDur = Math.min(snippetSec, totalDur);

  const region =
    totalDur <= snippetSec + 0.5
      ? { start: 0, end: 1 }
      : detectPeakChorusLoopRegion(buffer, actualDur);

  const startSample = Math.max(0, Math.floor(region.start * buffer.length));
  const snippetSamples = Math.min(
    buffer.length - startSample,
    Math.max(1, Math.round(actualDur * fs))
  );
  const endSample = startSample + snippetSamples;

  const numCh = Math.min(2, buffer.numberOfChannels);
  const fadeInSamples = Math.min(Math.floor(snippetSamples * 0.15), Math.round(0.45 * fs));
  const fadeOutSamples = Math.min(Math.floor(snippetSamples * 0.2), Math.round(1.1 * fs));

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numCh; ch++) {
    const src = buffer.getChannelData(ch);
    const out = new Float32Array(snippetSamples);
    for (let i = 0; i < snippetSamples; i++) {
      let env = 1.0;
      if (fadeInSamples > 0 && i < fadeInSamples) {
        env *= Math.sin(((i / fadeInSamples) * Math.PI) / 2);
      }
      const rem = snippetSamples - 1 - i;
      if (fadeOutSamples > 0 && rem < fadeOutSamples) {
        env *= Math.sin(((rem / fadeOutSamples) * Math.PI) / 2);
      }
      out[i] = src[startSample + i] * env;
    }
    channels.push(out);
  }

  return {
    buffer: createAudioBufferFromChannels(channels, fs),
    startSec: startSample / fs,
    endSec: endSample / fs,
  };
}
