import { fftRadix2 } from './audioAnalysisService';
import { createAudioBufferFromChannels } from './audioProcessingService';
import { resampleAudioBuffer } from './resamplerService';

export type NoiseRemovalMode = 'vocal' | 'full-mix';
export type HumFrequency = 'off' | '50hz' | '60hz';

export interface NoiseRemovalOptions {
  mode: NoiseRemovalMode;
  strength: number; // 0 - 100
  humFrequency: HumFrequency; // 50 Hz (Nigeria/UK/EU mains & generators) or 60 Hz (US)
  rumbleFilter: boolean;
  onProgress?: (stage: string, pct: number) => void;
}

export interface NoiseRemovalResult {
  buffer: AudioBuffer;
  engineUsed: 'deepfilternet3-wasm' | 'spectral-wiener-dsp';
  beforeNoiseFloorDb: number;
  afterNoiseFloorDb: number;
  noiseReducedDb: number;
}

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function designNotch(fs: number, f0: number, Q = 18): Biquad {
  const freq = Math.max(20, Math.min(fs * 0.45, f0));
  const w0 = (2 * Math.PI * freq) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha;
  return {
    b0: 1 / a0,
    b1: (-2 * cos) / a0,
    b2: 1 / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

function designHighPass(fs: number, f0: number, Q = Math.SQRT1_2): Biquad {
  const freq = Math.max(15, Math.min(fs * 0.45, f0));
  const w0 = (2 * Math.PI * freq) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha;
  return {
    b0: ((1 + cos) / 2) / a0,
    b1: -(1 + cos) / a0,
    b2: ((1 + cos) / 2) / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

function applyBiquadInPlace(data: Float32Array, c: Biquad): void {
  let z1 = 0;
  let z2 = 0;
  const { b0, b1, b2, a1, a2 } = c;
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    data[i] = y;
  }
}

export function estimateNoiseFloorDb(channels: Float32Array[], sampleRate: number): number {
  const ch0 = channels[0];
  const ch1 = channels.length > 1 ? channels[1] : ch0;
  const len = ch0.length;
  const win = Math.max(128, Math.floor(sampleRate * 0.05));
  const step = Math.max(win, Math.floor(len / 240));
  const rmsList: number[] = [];

  for (let start = 0; start + win <= len; start += step) {
    let sq = 0;
    for (let i = 0; i < win; i++) {
      const s = 0.5 * (ch0[start + i] + ch1[start + i]);
      sq += s * s;
    }
    const r = Math.sqrt(sq / win);
    if (r > 1e-7) rmsList.push(20 * Math.log10(r));
  }
  if (rmsList.length === 0) return -90;
  rmsList.sort((a, b) => a - b);
  return parseFloat(rmsList[Math.floor(rmsList.length * 0.08)].toFixed(1));
}

/**
 * High-precision STFT Overlap-Add Minimum-Statistics Wiener spectral suppressor + harmonic hum removal.
 * Works across all browsers and Node/Jest with zero server cost, preserving vocal articulation and musical transients.
 */
export function runSpectralWienerDenoiseChannels(
  inputChannels: Float32Array[],
  sampleRate: number,
  options: Omit<NoiseRemovalOptions, 'onProgress'>
): Float32Array[] {
  const strength = Math.max(0, Math.min(100, options.strength)) / 100;
  const outChannels = inputChannels.map((ch) => new Float32Array(ch));
  if (strength <= 0.01 && options.humFrequency === 'off' && !options.rumbleFilter) {
    return outChannels;
  }

  // 1. Subsonic rumble & electrical mains/generator hum notch bank (50/60 Hz + harmonics 2x, 3x, 4x)
  const hpfFreq = options.mode === 'vocal' ? 75 : 30;
  const hp1 = designHighPass(sampleRate, hpfFreq, 0.5411961);
  const hp2 = designHighPass(sampleRate, hpfFreq, 1.3065630);

  const humBase = options.humFrequency === '50hz' ? 50 : options.humFrequency === '60hz' ? 60 : 0;
  const humFilters: Biquad[] = [];
  if (humBase > 0) {
    humFilters.push(
      designNotch(sampleRate, humBase, 16),
      designNotch(sampleRate, humBase * 2, 20),
      designNotch(sampleRate, humBase * 3, 24),
      designNotch(sampleRate, humBase * 4, 28)
    );
  }

  for (let ch = 0; ch < outChannels.length; ch++) {
    const data = outChannels[ch];
    if (options.rumbleFilter) {
      applyBiquadInPlace(data, hp1);
      applyBiquadInPlace(data, hp2);
    }
    for (const nf of humFilters) {
      applyBiquadInPlace(data, nf);
    }
  }

  if (strength <= 0.01) return outChannels;

  // 2. STFT Minimum-Statistics Noise Profile Estimation & Wiener Gain Smoothing (2048-pt Hann, 75% overlap)
  const fftSize = 2048;
  const hop = fftSize >> 2; // 512 samples
  const half = fftSize >> 1;

  const hann = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }

  const real = new Float32Array(fftSize);
  const imag = new Float32Array(fftSize);

  // Over-subtraction and floor depth differ between raw vocals vs full mixes so music transients stay untouched
  const overSub = options.mode === 'vocal' ? 1.1 + strength * 1.9 : 0.7 + strength * 1.05;
  const gainFloor = options.mode === 'vocal' ? Math.max(0.03, 0.35 - strength * 0.30) : Math.max(0.18, 0.55 - strength * 0.34);

  for (let ch = 0; ch < outChannels.length; ch++) {
    const src = outChannels[ch];
    const len = src.length;
    if (len < fftSize) continue;

    const totalFrames = Math.floor((len - fftSize) / hop) + 1;
    // Pass 1: Estimate stationary noise power spectrum from the quietest 12% of frames
    const frameEnergies: Array<{ frameIdx: number; energy: number }> = [];
    const probeStride = Math.max(1, Math.floor(totalFrames / 300));
    for (let f = 0; f < totalFrames; f += probeStride) {
      const start = f * hop;
      let e = 0;
      for (let i = 0; i < fftSize; i += 4) {
        const s = src[start + i];
        e += s * s;
      }
      frameEnergies.push({ frameIdx: f, energy: e });
    }
    frameEnergies.sort((a, b) => a.energy - b.energy);
    const quietCount = Math.max(2, Math.min(28, Math.ceil(frameEnergies.length * 0.14)));

    const noisePsd = new Float64Array(half + 1);
    for (let q = 0; q < quietCount; q++) {
      const start = frameEnergies[q].frameIdx * hop;
      real.fill(0);
      imag.fill(0);
      for (let i = 0; i < fftSize; i++) real[i] = src[start + i] * hann[i];
      fftRadix2(real, imag);
      for (let b = 0; b <= half; b++) {
        const p = real[b] * real[b] + imag[b] * imag[b];
        noisePsd[b] += p;
      }
    }
    for (let b = 0; b <= half; b++) {
      noisePsd[b] = (noisePsd[b] / quietCount) * overSub;
    }

    // Pass 2: Overlap-Add Wiener filtering with temporal decision-directed smoothing (zero musical-noise chirps)
    const out = new Float32Array(len);
    const norm = new Float32Array(len);
    const prevGain = new Float32Array(half + 1);
    prevGain.fill(1.0);
    const curGain = new Float32Array(half + 1);

    for (let f = 0; f < totalFrames; f++) {
      const start = f * hop;
      real.fill(0);
      imag.fill(0);
      for (let i = 0; i < fftSize; i++) real[i] = src[start + i] * hann[i];
      fftRadix2(real, imag);

      for (let b = 0; b <= half; b++) {
        const magSq = real[b] * real[b] + imag[b] * imag[b];
        const noiseP = noisePsd[b];
        const snrPost = magSq / Math.max(noiseP, 1e-12);
        const rawG = snrPost <= 1.0 ? gainFloor : Math.max(gainFloor, 1 - 1 / snrPost);
        // Temporal smoothing prevents watery artifacts
        const smoothG = 0.62 * prevGain[b] + 0.38 * rawG;
        prevGain[b] = smoothG;
        curGain[b] = smoothG;
      }

      // 3-bin frequency smoothing for organic timbre
      for (let b = 1; b < half; b++) {
        const g = 0.2 * curGain[b - 1] + 0.6 * curGain[b] + 0.2 * curGain[b + 1];
        real[b] *= g;
        imag[b] *= g;
        real[fftSize - b] *= g;
        imag[fftSize - b] *= g;
      }
      real[0] *= curGain[0];
      imag[0] *= curGain[0];
      real[half] *= curGain[half];
      imag[half] *= curGain[half];

      fftRadix2(real, imag, true);

      for (let i = 0; i < fftSize; i++) {
        const w = hann[i];
        out[start + i] += real[i] * w;
        norm[start + i] += w * w;
      }
    }

    for (let i = 0; i < len; i++) {
      if (norm[i] > 1e-5) {
        const cleaned = out[i] / norm[i];
        // Gentle dry/wet protection so natural vocal breath never feels choked
        const wetMix = 0.55 + strength * 0.45;
        src[i] = src[i] * (1 - wetMix) + cleaned * wetMix;
      }
    }
  }

  return outChannels;
}

/**
 * Attempts real DeepFilterNet3 48 kHz WebAssembly neural denoising via OfflineAudioContext.
 * Returns null cleanly if unsupported/offline so caller falls back seamlessly to spectral Wiener DSP.
 */
async function tryDeepFilterNet3Wasm(
  inputBuffer: AudioBuffer,
  strengthPct: number,
  onProgress?: (stage: string, pct: number) => void
): Promise<AudioBuffer | null> {
  if (
    typeof window === 'undefined' ||
    typeof OfflineAudioContext === 'undefined' ||
    typeof WebAssembly === 'undefined'
  ) {
    return null;
  }
  // Keep offline neural pass safe for phone memory on very long tracks (> 6 min)
  if (inputBuffer.duration > 360) return null;

  try {
    onProgress?.('Loading DeepFilterNet3 WebAssembly neural model', 18);
    const mod = await import('deepfilternet3-noise-filter');
    const DeepFilterNet3Core = mod?.DeepFilterNet3Core;
    if (!DeepFilterNet3Core) return null;

    // DeepFilterNet3 operates natively at 48 kHz
    const work48k =
      inputBuffer.sampleRate === 48000
        ? inputBuffer
        : resampleAudioBuffer(inputBuffer, 48000, -0.3);

    const numCh = Math.min(2, work48k.numberOfChannels);
    const renderedChannels: Float32Array[] = [];

    for (let ch = 0; ch < numCh; ch++) {
      onProgress?.(
        numCh === 1
          ? 'Running DeepFilterNet3 neural denoiser'
          : `Running DeepFilterNet3 neural denoiser (channel ${ch + 1}/${numCh})`,
        30 + ch * 32
      );
      const offlineCtx = new OfflineAudioContext(1, work48k.length, 48000);
      const core = new DeepFilterNet3Core({
        sampleRate: 48000,
        noiseReductionLevel: Math.round(Math.max(10, Math.min(100, strengthPct))),
      });
      await Promise.race([
        core.initialize(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('DeepFilterNet3 WASM load timed out')), 14000)
        ),
      ]);
      const workletNode = await core.createAudioWorkletNode(
        offlineCtx as unknown as AudioContext
      );
      core.setSuppressionLevel(Math.round(Math.max(10, Math.min(100, strengthPct))));

      const monoBuf = offlineCtx.createBuffer(1, work48k.length, 48000);
      monoBuf.copyToChannel(work48k.getChannelData(ch), 0);
      const srcNode = offlineCtx.createBufferSource();
      srcNode.buffer = monoBuf;
      srcNode.connect(workletNode);
      workletNode.connect(offlineCtx.destination);
      srcNode.start(0);

      const rendered = await offlineCtx.startRendering();
      core.destroy();
      renderedChannels.push(new Float32Array(rendered.getChannelData(0)));
    }

    const out48k = createAudioBufferFromChannels(renderedChannels, 48000);
    if (inputBuffer.sampleRate === 44100 || inputBuffer.sampleRate === 96000) {
      return resampleAudioBuffer(out48k, inputBuffer.sampleRate, -0.3);
    }
    return out48k;
  } catch {
    return null;
  }
}

/**
 * Full browser-side Bedroom Noise Remover:
 * - Vocal mode: runs DeepFilterNet3 48 kHz WASM neural noise suppression first (with seamless STFT Wiener fallback)
 *   plus optional 50/60 Hz mains/generator hum notches and sub-75 Hz rumble filter.
 * - Full-Mix mode: runs musical STFT Wiener + hum notch cleaner so beats and percussion remain punchy.
 */
export async function removeBedroomNoise(
  inputBuffer: AudioBuffer,
  options: NoiseRemovalOptions
): Promise<NoiseRemovalResult> {
  const numCh = Math.min(2, inputBuffer.numberOfChannels);
  const origChannels: Float32Array[] = [];
  for (let ch = 0; ch < numCh; ch++) {
    origChannels.push(new Float32Array(inputBuffer.getChannelData(ch)));
  }

  options.onProgress?.('Measuring input noise floor', 8);
  const beforeNoiseFloorDb = estimateNoiseFloorDb(origChannels, inputBuffer.sampleRate);

  let engineUsed: 'deepfilternet3-wasm' | 'spectral-wiener-dsp' = 'spectral-wiener-dsp';
  let processedChannels: Float32Array[];

  if (options.mode === 'vocal' && options.strength >= 10) {
    const neuralBuf = await tryDeepFilterNet3Wasm(
      inputBuffer,
      options.strength,
      options.onProgress
    );
    if (neuralBuf) {
      engineUsed = 'deepfilternet3-wasm';
      const neuralCh: Float32Array[] = [];
      for (let ch = 0; ch < Math.min(2, neuralBuf.numberOfChannels); ch++) {
        neuralCh.push(new Float32Array(neuralBuf.getChannelData(ch)));
      }
      // Apply optional mains hum notch & rumble filter on top of DeepFilterNet3 output
      processedChannels = runSpectralWienerDenoiseChannels(neuralCh, inputBuffer.sampleRate, {
        mode: 'vocal',
        strength: 0,
        humFrequency: options.humFrequency,
        rumbleFilter: options.rumbleFilter,
      });
    } else {
      options.onProgress?.('Running studio spectral noise suppressor', 55);
      processedChannels = runSpectralWienerDenoiseChannels(
        origChannels,
        inputBuffer.sampleRate,
        options
      );
    }
  } else {
    // Full-mix pre-master cleanup: strip 50/60 Hz generator hum + spectral room hiss floor,
    // plus subtle DeepFilterNet3 WASM neural floor blend when available so shakers/hats stay crisp
    options.onProgress?.('Cleaning AC hum, generator buzz & room hiss floor', 42);
    const spectralClean = runSpectralWienerDenoiseChannels(
      origChannels,
      inputBuffer.sampleRate,
      options
    );
    const neuralBlendStrength = Math.round(Math.min(48, options.strength * 0.65));
    const neuralBuf =
      options.strength >= 35
        ? await tryDeepFilterNet3Wasm(inputBuffer, neuralBlendStrength, options.onProgress)
        : null;

    if (neuralBuf && neuralBuf.length === spectralClean[0].length) {
      engineUsed = 'deepfilternet3-wasm';
      // Blend 35% neural vocal-core cleanup with 65% musical STFT Wiener so hats/transients remain untouched
      const neuralWet = 0.35;
      processedChannels = spectralClean.map((chData, chIdx) => {
        const nData = neuralBuf.getChannelData(Math.min(chIdx, neuralBuf.numberOfChannels - 1));
        const out = new Float32Array(chData.length);
        for (let i = 0; i < chData.length; i++) {
          out[i] = chData[i] * (1 - neuralWet) + nData[i] * neuralWet;
        }
        return out;
      });
    } else {
      processedChannels = spectralClean;
    }
  }

  options.onProgress?.('Verifying cleaned noise floor', 92);
  const afterNoiseFloorDb = estimateNoiseFloorDb(processedChannels, inputBuffer.sampleRate);
  const noiseReducedDb = parseFloat(Math.max(0, beforeNoiseFloorDb - afterNoiseFloorDb).toFixed(1));

  const outBuf = createAudioBufferFromChannels(processedChannels, inputBuffer.sampleRate);
  options.onProgress?.('Noise removal complete', 100);

  return {
    buffer: outBuf,
    engineUsed,
    beforeNoiseFloorDb,
    afterNoiseFloorDb,
    noiseReducedDb,
  };
}
