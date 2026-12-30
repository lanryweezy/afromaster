import { AudioAnalysis, BandDynamics, MasteringSettings, SaturationFlavor, StemType } from '../types';
import { parseTargetLufs } from '../constants';
import {
  analyzeChannels,
  computeITU1770Loudness,
  computeTruePeakLinear,
  fftRadix2,
} from './audioAnalysisService';
import { resolveEffectiveSettings } from './masteringPresets';

export type ProcessingProgressCallback = (stage: string, progress: number) => void;

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

const DB_TO_LIN = (db: number) => Math.pow(10, db / 20);
const LIN_TO_DB = (lin: number) => 20 * Math.log10(Math.max(lin, 1e-7));

// --- RBJ Audio EQ Cookbook Biquad Designers ---

function designHighPass(fs: number, fc: number, Q = Math.SQRT1_2): BiquadCoeffs {
  const freq = Math.max(10, Math.min(fs * 0.45, fc));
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

function designLowPass(fs: number, fc: number, Q = Math.SQRT1_2): BiquadCoeffs {
  const freq = Math.max(10, Math.min(fs * 0.45, fc));
  const w0 = (2 * Math.PI * freq) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha;
  return {
    b0: ((1 - cos) / 2) / a0,
    b1: (1 - cos) / a0,
    b2: ((1 - cos) / 2) / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

function designBandPass(fs: number, fc: number, Q = 1.4): BiquadCoeffs {
  const freq = Math.max(20, Math.min(fs * 0.45, fc));
  const w0 = (2 * Math.PI * freq) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha;
  return {
    b0: alpha / a0,
    b1: 0,
    b2: -alpha / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

function designAllPass(fs: number, fc: number, Q = Math.SQRT1_2): BiquadCoeffs {
  const freq = Math.max(10, Math.min(fs * 0.45, fc));
  const w0 = (2 * Math.PI * freq) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha;
  return {
    b0: (1 - alpha) / a0,
    b1: (-2 * cos) / a0,
    b2: (1 + alpha) / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha) / a0,
  };
}

function designLowShelf(fs: number, fc: number, gainDb: number, slope = 0.85): BiquadCoeffs {
  const freq = Math.max(20, Math.min(fs * 0.45, fc));
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freq) / fs;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = (sin / 2) * Math.sqrt((A + 1 / A) * (1 / slope - 1) + 2);
  const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
  const a0 = (A + 1) + (A - 1) * cos + twoSqrtAAlpha;
  return {
    b0: (A * ((A + 1) - (A - 1) * cos + twoSqrtAAlpha)) / a0,
    b1: (2 * A * ((A - 1) - (A + 1) * cos)) / a0,
    b2: (A * ((A + 1) - (A - 1) * cos - twoSqrtAAlpha)) / a0,
    a1: (-2 * ((A - 1) + (A + 1) * cos)) / a0,
    a2: ((A + 1) + (A - 1) * cos - twoSqrtAAlpha) / a0,
  };
}

function designHighShelf(fs: number, fc: number, gainDb: number, slope = 0.85): BiquadCoeffs {
  const freq = Math.max(20, Math.min(fs * 0.45, fc));
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freq) / fs;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = (sin / 2) * Math.sqrt((A + 1 / A) * (1 / slope - 1) + 2);
  const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
  const a0 = (A + 1) - (A - 1) * cos + twoSqrtAAlpha;
  return {
    b0: (A * ((A + 1) + (A - 1) * cos + twoSqrtAAlpha)) / a0,
    b1: (-2 * A * ((A - 1) + (A + 1) * cos)) / a0,
    b2: (A * ((A + 1) + (A - 1) * cos - twoSqrtAAlpha)) / a0,
    a1: (2 * ((A - 1) - (A + 1) * cos)) / a0,
    a2: ((A + 1) - (A - 1) * cos - twoSqrtAAlpha) / a0,
  };
}

function designPeaking(fs: number, fc: number, gainDb: number, Q = 1.0): BiquadCoeffs {
  const freq = Math.max(20, Math.min(fs * 0.45, fc));
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freq) / fs;
  const cos = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Q);
  const a0 = 1 + alpha / A;
  return {
    b0: (1 + alpha * A) / a0,
    b1: (-2 * cos) / a0,
    b2: (1 - alpha * A) / a0,
    a1: (-2 * cos) / a0,
    a2: (1 - alpha / A) / a0,
  };
}

function biquadMagnitudeAt(c: BiquadCoeffs, freqHz: number, fs: number): number {
  const w = (2 * Math.PI * freqHz) / fs;
  const cos1 = Math.cos(w);
  const cos2 = Math.cos(2 * w);
  const sin1 = Math.sin(w);
  const sin2 = Math.sin(2 * w);
  const numR = c.b0 + c.b1 * cos1 + c.b2 * cos2;
  const numI = -(c.b1 * sin1 + c.b2 * sin2);
  const denR = 1 + c.a1 * cos1 + c.a2 * cos2;
  const denI = -(c.a1 * sin1 + c.a2 * sin2);
  const numMag = Math.hypot(numR, numI);
  const denMag = Math.max(1e-12, Math.hypot(denR, denI));
  return numMag / denMag;
}

function filterInPlace(data: Float32Array, c: BiquadCoeffs): void {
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

function filterCopy(input: Float32Array, c: BiquadCoeffs): Float32Array {
  const out = new Float32Array(input.length);
  let z1 = 0;
  let z2 = 0;
  const { b0, b1, b2, a1, a2 } = c;
  for (let i = 0; i < input.length; i++) {
    const x = input[i];
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    out[i] = y;
  }
  return out;
}

// --- Stage 1: Restoration (Cubic De-Clip, Downward Expander De-Noise, M/S De-Reverb) ---

function applyDeClip(channels: [Float32Array, Float32Array], amount: number): void {
  if (amount <= 0) return;
  const strength = Math.min(1, amount / 100);
  const clipThresh = 0.996 - strength * 0.04;

  for (let ch = 0; ch < 2; ch++) {
    const data = channels[ch];
    const len = data.length;
    let i = 2;
    while (i < len - 3) {
      if (Math.abs(data[i]) >= clipThresh) {
        const sign = Math.sign(data[i]);
        const start = i;
        while (i < len - 3 && Math.abs(data[i]) >= clipThresh && Math.sign(data[i]) === sign) {
          i++;
        }
        const end = i;
        const runLen = end - start;
        if (runLen >= 2 && runLen <= 64 && start >= 2 && end < len - 2) {
          const y0 = data[start - 1];
          const y1 = data[end];
          const m0 = (data[start - 1] - data[start - 2]) * (runLen + 1) * (0.65 + 0.35 * strength);
          const m1 = (data[end + 1] - data[end]) * (runLen + 1) * (0.65 + 0.35 * strength);
          for (let k = 0; k < runLen; k++) {
            const t = (k + 1) / (runLen + 1);
            const t2 = t * t;
            const t3 = t2 * t;
            const recon =
              (2 * t3 - 3 * t2 + 1) * y0 +
              (t3 - 2 * t2 + t) * m0 +
              (-2 * t3 + 3 * t2) * y1 +
              (t3 - t2) * m1;
            const clamped = Math.max(-1.6, Math.min(1.6, recon));
            data[start + k] = data[start + k] * (1 - strength) + clamped * strength;
          }
        }
      } else {
        i++;
      }
    }
  }
}

function applyDeNoise(
  channels: [Float32Array, Float32Array],
  sampleRate: number,
  amount: number,
  noiseFloorDb: number
): void {
  if (amount <= 0) return;
  const strength = Math.min(1, amount / 100);
  const len = channels[0].length;
  const [chL, chR] = channels;

  const gateThreshDb = Math.max(-68, Math.min(-36, noiseFloorDb + 6 + strength * 10));
  const maxAttenDb = -4 - strength * 14;
  const attCoeff = Math.exp(-1 / (0.008 * sampleRate));
  const relCoeff = Math.exp(-1 / (0.14 * sampleRate));

  const hfL = filterCopy(chL, designHighPass(sampleRate, 6200, 0.707));
  const hfR = filterCopy(chR, designHighPass(sampleRate, 6200, 0.707));

  let env = 0;
  for (let i = 0; i < len; i++) {
    const level = Math.max(Math.abs(chL[i]), Math.abs(chR[i]));
    env = level > env ? attCoeff * env + (1 - attCoeff) * level : relCoeff * env + (1 - relCoeff) * level;
    const envDb = LIN_TO_DB(env);

    let gain = 1.0;
    let hfGain = 1.0;
    if (envDb < gateThreshDb) {
      const below = gateThreshDb - envDb;
      const reductionDb = Math.max(maxAttenDb, -below * (0.4 + strength * 0.8));
      gain = DB_TO_LIN(reductionDb);
      hfGain = DB_TO_LIN(Math.max(-12 * strength, reductionDb * 0.6));
    }

    const dryL = chL[i] - hfL[i];
    const dryR = chR[i] - hfR[i];
    chL[i] = (dryL + hfL[i] * hfGain) * gain;
    chR[i] = (dryR + hfR[i] * hfGain) * gain;
  }
}

function applyDeReverb(channels: [Float32Array, Float32Array], sampleRate: number, amount: number): void {
  if (amount <= 0) return;
  const strength = Math.min(1, amount / 100);
  const [chL, chR] = channels;
  const len = chL.length;

  const fastCoeff = Math.exp(-1 / (0.006 * sampleRate));
  const slowCoeff = Math.exp(-1 / (0.18 * sampleRate));
  let fastEnv = 0;
  let slowEnv = 0;

  for (let i = 0; i < len; i++) {
    const mid = 0.5 * (chL[i] + chR[i]);
    const side = 0.5 * (chL[i] - chR[i]);
    const absMid = Math.abs(mid);
    fastEnv = fastCoeff * fastEnv + (1 - fastCoeff) * absMid;
    slowEnv = slowCoeff * slowEnv + (1 - slowCoeff) * absMid;
    const ratio = fastEnv / Math.max(slowEnv, 1e-6);
    const tailFactor = Math.max(0, Math.min(1, 1 - ratio));
    const newSide = side * (1 - strength * 0.65 * tailFactor);
    chL[i] = mid + newSide;
    chR[i] = mid - newSide;
  }
}

// --- Stage 2: DC Removal, Auto Gain-Staging, L/R Balance Trim & 24 dB/oct Subsonic HPF ---

function applyInputConditioning(
  channels: [Float32Array, Float32Array],
  sampleRate: number,
  settings: MasteringSettings,
  inputAnalysis: AudioAnalysis
): void {
  const hpfHz = settings.subsonicFilterHz || 26;
  const hpf1 = designHighPass(sampleRate, hpfHz, 0.5411961);
  const hpf2 = designHighPass(sampleRate, hpfHz, 1.3065630);

  // Auto Gain-Staging: normalize input to -18 LUFS / -3 dBTP analog sweet spot before nonlinear stages
  const autoTrimLin = settings.autoGainStaging
    ? DB_TO_LIN(inputAnalysis.mixHealth?.recommendedPreGainDb || 0)
    : 1.0;

  // L/R balance compensation: positive lrBalanceTrimDb attenuates Left and boosts Right equally
  const halfBalDb = (settings.lrBalanceTrimDb || 0) * 0.5;
  const gainL = (settings.preGain || 1.0) * autoTrimLin * DB_TO_LIN(-halfBalDb);
  const gainR = (settings.preGain || 1.0) * autoTrimLin * DB_TO_LIN(halfBalDb);
  const gains = [gainL, gainR];

  for (let ch = 0; ch < 2; ch++) {
    const data = channels[ch];
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i];
    const mean = sum / Math.max(1, data.length);
    const g = gains[ch];
    for (let i = 0; i < data.length; i++) {
      data[i] = (data[i] - mean) * g;
    }
    if (hpfHz >= 18) {
      filterInPlace(data, hpf1);
      filterInPlace(data, hpf2);
    }
  }
}

// --- Stage 3: Smart Reference Matching (7-Band FFT EQ + Dynamics PLR + Stereo Width + Loudness) ---

function calibrateSettingsFromReference(
  settings: MasteringSettings,
  inputAnalysis: AudioAnalysis,
  referenceAnalysis?: AudioAnalysis | null
): { settings: MasteringSettings; matchedTargetLufs: number | null } {
  if (!referenceAnalysis) return { settings, matchedTargetLufs: null };
  const rm = settings.referenceMatch || {
    matchEq: true,
    matchLoudness: false,
    matchDynamics: false,
    matchStereoWidth: false,
    matchStrength: 75,
  };
  const strength = Math.max(0.15, Math.min(1.0, (rm.matchStrength ?? 75) / 100));

  const next: MasteringSettings = {
    ...settings,
    transientShaper: { ...settings.transientShaper },
    bands: {
      low: { ...settings.bands.low },
      mid: { ...settings.bands.mid },
      high: { ...settings.bands.high },
    },
  };

  // 1. Smart Dynamics (PLR) Matching: adapt multiband ratios/thresholds & transient punch to ref PLR
  if (rm.matchDynamics) {
    const plrDelta = referenceAnalysis.dynamicRange - inputAnalysis.dynamicRange;
    if (plrDelta < -0.4) {
      // Reference is denser / tighter -> increase multiband control proportionally
      const densityNeed = Math.min(1.0, Math.abs(plrDelta) / 6.0) * strength;
      next.bands.low.threshold = Math.max(-28, next.bands.low.threshold - densityNeed * 4.5);
      next.bands.mid.threshold = Math.max(-28, next.bands.mid.threshold - densityNeed * 4.0);
      next.bands.high.threshold = Math.max(-28, next.bands.high.threshold - densityNeed * 3.5);
      next.bands.low.ratio = Math.min(5.5, next.bands.low.ratio + densityNeed * 1.4);
      next.bands.mid.ratio = Math.min(4.5, next.bands.mid.ratio + densityNeed * 1.2);
      next.bands.high.ratio = Math.min(4.0, next.bands.high.ratio + densityNeed * 1.0);
    } else if (plrDelta > 0.4) {
      // Reference is more open / dynamic -> relax multiband compression & open transients
      const openNeed = Math.min(1.0, plrDelta / 6.0) * strength;
      next.bands.low.threshold = Math.min(-10, next.bands.low.threshold + openNeed * 4.0);
      next.bands.mid.threshold = Math.min(-10, next.bands.mid.threshold + openNeed * 4.0);
      next.bands.high.threshold = Math.min(-12, next.bands.high.threshold + openNeed * 3.5);
      next.bands.low.ratio = Math.max(1.4, next.bands.low.ratio - openNeed * 1.2);
      next.bands.mid.ratio = Math.max(1.3, next.bands.mid.ratio - openNeed * 0.9);
      next.bands.high.ratio = Math.max(1.3, next.bands.high.ratio - openNeed * 0.8);
      next.transientShaper.lowAttack = Math.min(60, next.transientShaper.lowAttack + openNeed * 16);
      next.transientShaper.midAttack = Math.min(50, next.transientShaper.midAttack + openNeed * 12);
    }
  }

  // 2. Smart Stereo Width Matching: converge stereoWidthRatio toward reference within safe phase limits
  if (rm.matchStereoWidth && inputAnalysis.stereoWidthRatio > 0.025 && referenceAnalysis.stereoWidthRatio > 0.025) {
    const ratio = referenceAnalysis.stereoWidthRatio / inputAnalysis.stereoWidthRatio;
    const blendedFactor = 1 + (Math.max(0.55, Math.min(1.6, ratio)) - 1) * strength;
    next.stereoWidthAmount = Math.max(68, Math.min(148, Math.round(100 * blendedFactor)));
  }

  // 3. Smart Integrated Loudness (LUFS) Matching
  const matchedTargetLufs = rm.matchLoudness
    ? Math.max(-18.0, Math.min(-6.5, referenceAnalysis.integratedLufs))
    : null;

  return { settings: next, matchedTargetLufs };
}

function applyReferenceSpectralMatching(
  channels: [Float32Array, Float32Array],
  sampleRate: number,
  inputAnalysis: AudioAnalysis,
  referenceAnalysis?: AudioAnalysis | null,
  matchStrength = 75
): void {
  if (!referenceAnalysis) return;
  const ref = referenceAnalysis.spectralBalance;
  const cur = inputAnalysis.spectralBalance;
  const scale = Math.max(0.15, Math.min(0.85, (matchStrength / 100) * 0.72));

  const bandSpecs = [
    { freq: 50, q: 0.9, refVal: ref.sub, curVal: cur.sub },
    { freq: 110, q: 1.0, refVal: ref.bass, curVal: cur.bass },
    { freq: 280, q: 1.1, refVal: ref.lowMid, curVal: cur.lowMid },
    { freq: 800, q: 1.0, refVal: ref.mid, curVal: cur.mid },
    { freq: 2200, q: 1.1, refVal: ref.upperMid, curVal: cur.upperMid },
    { freq: 5200, q: 1.0, refVal: ref.presence, curVal: cur.presence },
    { freq: 11500, q: 0.85, refVal: ref.air, curVal: cur.air },
  ];

  for (const band of bandSpecs) {
    if (band.refVal <= 1e-5 || band.curVal <= 1e-5) continue;
    const rawDiffDb = 20 * Math.log10(band.refVal / band.curVal);
    const matchDb = Math.max(-4.5, Math.min(4.5, rawDiffDb * scale));
    if (Math.abs(matchDb) < 0.2) continue;

    const coeffs = designPeaking(sampleRate, band.freq, matchDb, band.q);
    filterInPlace(channels[0], coeffs);
    filterInPlace(channels[1], coeffs);
  }
}

// --- Stage 4: Dual-Mode 5-Band Mastering EQ (Minimum-Phase OR True Linear-Phase FIR FFT Overlap-Add) ---

function buildEqFilterList(sampleRate: number, settings: MasteringSettings): BiquadCoeffs[] {
  const { eq } = settings;
  const filters: BiquadCoeffs[] = [];
  if (Math.abs(eq.bassGain) >= 0.05) filters.push(designLowShelf(sampleRate, eq.bassFreq, eq.bassGain, 0.78));
  if (Math.abs(eq.lowMidGain) >= 0.05) filters.push(designPeaking(sampleRate, 280, eq.lowMidGain, 1.15));
  if (Math.abs(eq.midGain) >= 0.05) filters.push(designPeaking(sampleRate, 1200, eq.midGain, 0.9));
  if (Math.abs(eq.presenceGain) >= 0.05) filters.push(designPeaking(sampleRate, 3500, eq.presenceGain, 1.05));
  if (Math.abs(eq.trebleGain) >= 0.05) filters.push(designHighShelf(sampleRate, eq.trebleFreq, eq.trebleGain, 0.75));
  return filters;
}

/**
 * True Linear-Phase FIR Mastering EQ via symmetric 513-tap Blackman-windowed kernel
 * and Radix-2 FFT Overlap-Add convolution with exact group-delay compensation.
 */
function applyLinearPhaseEQ(
  channels: [Float32Array, Float32Array],
  sampleRate: number,
  filters: BiquadCoeffs[]
): void {
  if (filters.length === 0) return;

  const kernelLen = 513; // Odd length => exact integer group delay = 256 samples
  const halfKernel = (kernelLen - 1) >> 1;
  const fftSize = 2048;
  const hopSize = fftSize - kernelLen + 1; // 1536 samples per overlap-add block

  // 1. Sample exact target magnitude response |H(f)| with zero phase
  const hReal = new Float32Array(fftSize);
  const hImag = new Float32Array(fftSize);
  const halfFft = fftSize >> 1;

  for (let k = 0; k <= halfFft; k++) {
    const freqHz = (k * sampleRate) / fftSize;
    let mag = 1.0;
    for (let f = 0; f < filters.length; f++) {
      mag *= biquadMagnitudeAt(filters[f], freqHz, sampleRate);
    }
    hReal[k] = mag;
    if (k > 0 && k < halfFft) {
      hReal[fftSize - k] = mag;
    }
  }

  // 2. Inverse FFT -> zero-phase impulse response -> shift & Blackman window to symmetric causal FIR
  fftRadix2(hReal, hImag, true);

  const kernelReal = new Float32Array(fftSize);
  const kernelImag = new Float32Array(fftSize);
  for (let n = 0; n < kernelLen; n++) {
    const srcIdx = (n - halfKernel + fftSize) & (fftSize - 1);
    const blackman =
      0.42 -
      0.5 * Math.cos((2 * Math.PI * n) / (kernelLen - 1)) +
      0.08 * Math.cos((4 * Math.PI * n) / (kernelLen - 1));
    kernelReal[n] = hReal[srcIdx] * blackman;
  }

  // Forward FFT of the linear-phase kernel
  fftRadix2(kernelReal, kernelImag, false);

  // 3. Fast FFT Overlap-Add convolution per channel with exact group-delay removal
  const blockReal = new Float32Array(fftSize);
  const blockImag = new Float32Array(fftSize);

  for (let ch = 0; ch < 2; ch++) {
    const input = channels[ch];
    const len = input.length;
    const convOut = new Float32Array(len + kernelLen);

    for (let pos = 0; pos < len; pos += hopSize) {
      blockReal.fill(0);
      blockImag.fill(0);
      const copyCount = Math.min(hopSize, len - pos);
      for (let i = 0; i < copyCount; i++) {
        blockReal[i] = input[pos + i];
      }

      fftRadix2(blockReal, blockImag, false);

      // Complex multiply by kernel spectrum
      for (let k = 0; k < fftSize; k++) {
        const aR = blockReal[k];
        const aI = blockImag[k];
        const bR = kernelReal[k];
        const bI = kernelImag[k];
        blockReal[k] = aR * bR - aI * bI;
        blockImag[k] = aR * bI + aI * bR;
      }

      fftRadix2(blockReal, blockImag, true);

      const outLimit = Math.min(fftSize, convOut.length - pos);
      for (let i = 0; i < outLimit; i++) {
        convOut[pos + i] += blockReal[i];
      }
    }

    // Remove exact halfKernel group delay so output aligns sample-for-sample with input
    for (let i = 0; i < len; i++) {
      input[i] = convOut[i + halfKernel];
    }
  }
}

function applyMasteringEQ(
  channels: [Float32Array, Float32Array],
  sampleRate: number,
  settings: MasteringSettings
): void {
  const filters = buildEqFilterList(sampleRate, settings);
  if (filters.length === 0) return;

  if (settings.eqPhaseMode === 'linear') {
    applyLinearPhaseEQ(channels, sampleRate, filters);
  } else {
    for (const f of filters) {
      filterInPlace(channels[0], f);
      filterInPlace(channels[1], f);
    }
  }
}

// --- Stage 5: Dynamic EQ (Frequency-Selective De-Esser 5-8 kHz & Boxiness Cut 250-450 Hz) ---

function applyDynamicBandCut(
  channels: [Float32Array, Float32Array],
  sampleRate: number,
  centerHz: number,
  Q: number,
  amountPct: number,
  thresholdRatio: number,
  maxCutDb: number,
  attackSec: number,
  releaseSec: number
): void {
  if (amountPct <= 0) return;
  const strength = Math.min(1, amountPct / 100);
  const [chL, chR] = channels;
  const len = chL.length;

  const bp = designBandPass(sampleRate, centerHz, Q);
  const bandL = filterCopy(chL, bp);
  const bandR = filterCopy(chR, bp);

  const att = Math.exp(-1 / (attackSec * sampleRate));
  const rel = Math.exp(-1 / (releaseSec * sampleRate));
  const broadRel = Math.exp(-1 / (0.08 * sampleRate));

  let bandEnv = 0;
  let broadEnv = 1e-4;

  for (let i = 0; i < len; i++) {
    const bLvl = Math.max(Math.abs(bandL[i]), Math.abs(bandR[i]));
    const fullLvl = Math.max(Math.abs(chL[i]), Math.abs(chR[i]));

    bandEnv = bLvl > bandEnv ? att * bandEnv + (1 - att) * bLvl : rel * bandEnv + (1 - rel) * bLvl;
    broadEnv = broadRel * broadEnv + (1 - broadRel) * fullLvl;

    const ratio = bandEnv / Math.max(broadEnv, 1e-4);
    let cutGain = 1.0;
    if (ratio > thresholdRatio) {
      const excess = Math.min(1, (ratio - thresholdRatio) / Math.max(0.1, thresholdRatio * 1.4));
      const cutDb = -maxCutDb * strength * excess;
      cutGain = DB_TO_LIN(cutDb);
    }

    const delta = 1.0 - cutGain;
    if (delta > 0.0001) {
      chL[i] -= bandL[i] * delta;
      chR[i] -= bandR[i] * delta;
    }
  }
}

function applyDynamicEQ(
  channels: [Float32Array, Float32Array],
  sampleRate: number,
  settings: MasteringSettings
): void {
  const { deEsserAmount, boxinessCutAmount } = settings.dynamicEq;
  // 5-8 kHz sibilance de-esser (only cuts when sibilance spikes relative to mix)
  if (deEsserAmount > 0) {
    applyDynamicBandCut(channels, sampleRate, 6500, 1.5, deEsserAmount, 0.22, 6.0, 0.002, 0.045);
  }
  // 250-450 Hz boxy snare/log-drum buildup control
  if (boxinessCutAmount > 0) {
    applyDynamicBandCut(channels, sampleRate, 330, 1.3, boxinessCutAmount, 0.34, 4.5, 0.008, 0.095);
  }
}

// --- Stage 6: Phase-Coherent 3-Band LR4 Multiband Dynamics + Per-Band Transient Shaper ---

function applyBandTransientShaper(
  L: Float32Array,
  R: Float32Array,
  sampleRate: number,
  attackPct: number,
  sustainPct: number
): void {
  if (Math.abs(attackPct) < 1 && Math.abs(sustainPct) < 1) return;
  const len = L.length;
  const attAmt = (attackPct / 100) * 6.0; // up to ±6 dB transient punch
  const susAmt = (sustainPct / 100) * 4.5; // up to ±4.5 dB sustain control

  const fastAtt = Math.exp(-1 / (0.002 * sampleRate));
  const fastRel = Math.exp(-1 / (0.022 * sampleRate));
  const slowAtt = Math.exp(-1 / (0.032 * sampleRate));
  const slowRel = Math.exp(-1 / (0.16 * sampleRate));

  let fastEnv = 0;
  let slowEnv = 0;

  for (let i = 0; i < len; i++) {
    const det = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    fastEnv = det > fastEnv ? fastAtt * fastEnv + (1 - fastAtt) * det : fastRel * fastEnv + (1 - fastRel) * det;
    slowEnv = det > slowEnv ? slowAtt * slowEnv + (1 - slowAtt) * det : slowRel * slowEnv + (1 - slowRel) * det;

    const denom = Math.max(slowEnv, fastEnv, 1e-4);
    const attackDelta = Math.max(0, (fastEnv - slowEnv) / denom);
    const sustainDelta = Math.max(0, (slowEnv - fastEnv) / denom);

    const dbChange = Math.max(-7, Math.min(7, attAmt * attackDelta + susAmt * sustainDelta));
    if (Math.abs(dbChange) > 0.01) {
      const g = DB_TO_LIN(dbChange);
      L[i] *= g;
      R[i] *= g;
    }
  }
}

function compressStereoBand(L: Float32Array, R: Float32Array, sampleRate: number, dyn: BandDynamics): void {
  const len = L.length;
  const thresh = dyn.threshold;
  const ratio = Math.max(1.0, dyn.ratio);
  const knee = Math.max(0.5, dyn.knee);
  const halfKnee = knee * 0.5;
  const attCoeff = Math.exp(-1 / (Math.max(0.001, dyn.attack) * sampleRate));
  const relCoeff = Math.exp(-1 / (Math.max(0.015, dyn.release) * sampleRate));
  const makeupLin = DB_TO_LIN(dyn.makeupGain);

  let env = 0;
  for (let i = 0; i < len; i++) {
    const detector = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    env = detector > env ? attCoeff * env + (1 - attCoeff) * detector : relCoeff * env + (1 - relCoeff) * detector;

    const envDb = LIN_TO_DB(env);
    let gainReductionDb = 0;
    if (envDb > thresh + halfKnee) {
      gainReductionDb = (thresh - envDb) * (1 - 1 / ratio);
    } else if (envDb > thresh - halfKnee) {
      const x = envDb - (thresh - halfKnee);
      gainReductionDb = -((1 - 1 / ratio) * x * x) / (2 * knee);
    }

    const totalGain = DB_TO_LIN(gainReductionDb) * makeupLin;
    L[i] *= totalGain;
    R[i] *= totalGain;
  }
}

function applyMultibandLR4AndTransients(
  channels: [Float32Array, Float32Array],
  sampleRate: number,
  settings: MasteringSettings
): void {
  const f1 = Math.max(80, Math.min(400, settings.crossover?.lowMidHz || 160));
  const f2 = Math.max(1500, Math.min(6000, settings.crossover?.midHighHz || 3200));

  const lp1 = designLowPass(sampleRate, f1, Math.SQRT1_2);
  const hp1 = designHighPass(sampleRate, f1, Math.SQRT1_2);
  const lp2 = designLowPass(sampleRate, f2, Math.SQRT1_2);
  const hp2 = designHighPass(sampleRate, f2, Math.SQRT1_2);
  const ap2 = designAllPass(sampleRate, f2, Math.SQRT1_2);

  const splitChannel = (src: Float32Array) => {
    const low = filterCopy(src, lp1);
    filterInPlace(low, lp1);
    filterInPlace(low, ap2);

    const upper = filterCopy(src, hp1);
    filterInPlace(upper, hp1);

    const mid = filterCopy(upper, lp2);
    filterInPlace(mid, lp2);

    const high = filterCopy(upper, hp2);
    filterInPlace(high, hp2);

    return { low, mid, high };
  };

  const L = splitChannel(channels[0]);
  const R = splitChannel(channels[1]);

  // Per-Band Transient Shaping (Kick/Log-Drum Punch & Mid Snap)
  const ts = settings.transientShaper;
  applyBandTransientShaper(L.low, R.low, sampleRate, ts.lowAttack, ts.lowSustain);
  applyBandTransientShaper(L.mid, R.mid, sampleRate, ts.midAttack, ts.midSustain);

  // Stereo-Linked Multiband Dynamics
  compressStereoBand(L.low, R.low, sampleRate, settings.bands.low);
  compressStereoBand(L.mid, R.mid, sampleRate, settings.bands.mid);
  compressStereoBand(L.high, R.high, sampleRate, settings.bands.high);

  const len = channels[0].length;
  for (let i = 0; i < len; i++) {
    channels[0][i] = L.low[i] + L.mid[i] + L.high[i];
    channels[1][i] = R.low[i] + R.mid[i] + R.high[i];
  }
}

// --- Stage 7: Mid/Side Parametric EQ, Stereo Sculptor & Elliptical Bass Mono ---

function applyMidSideEqAndSculptor(
  channels: [Float32Array, Float32Array],
  sampleRate: number,
  settings: MasteringSettings
): void {
  const [chL, chR] = channels;
  const len = chL.length;

  const mid = new Float32Array(len);
  const side = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    mid[i] = 0.5 * (chL[i] + chR[i]);
    side[i] = 0.5 * (chL[i] - chR[i]);
  }

  // Dedicated Mid/Side Parametric EQ
  const ms = settings.midSideEq;
  if (Math.abs(ms.midBassGain) >= 0.05) {
    filterInPlace(mid, designLowShelf(sampleRate, 100, ms.midBassGain, 0.8));
  }
  if (Math.abs(ms.midPresenceGain) >= 0.05) {
    filterInPlace(mid, designPeaking(sampleRate, 2800, ms.midPresenceGain, 1.1));
  }
  if (Math.abs(ms.sideMudCut) >= 0.05) {
    filterInPlace(side, designPeaking(sampleRate, 220, ms.sideMudCut, 1.0));
  }
  if (Math.abs(ms.sideAirGain) >= 0.05) {
    filterInPlace(side, designHighShelf(sampleRate, 8500, ms.sideAirGain, 0.75));
  }

  // Elliptical Bass Mono Filter (24 dB/oct standard, 48 dB/oct when >= 130Hz or Vinyl lathe mode)
  const monoHz = settings.vinylMode.enabled
    ? Math.max(settings.bassMonoFreqHz, settings.vinylMode.ellipticalMonoHz || 150)
    : settings.bassMonoFreqHz;

  if (monoHz >= 50) {
    const hpfA = designHighPass(sampleRate, monoHz, 0.5411961);
    const hpfB = designHighPass(sampleRate, monoHz, 1.3065630);
    filterInPlace(side, hpfA);
    filterInPlace(side, hpfB);
    if (settings.vinylMode.enabled || monoHz >= 130) {
      filterInPlace(side, hpfA);
      filterInPlace(side, hpfB);
    }
  }

  // Vinyl Pre-Master: tame >10 kHz Side energy to prevent vertical stylus groove over-excursion
  if (settings.vinylMode.enabled) {
    filterInPlace(side, designLowPass(sampleRate, 10500, Math.SQRT1_2));
  }

  const widthFactor = Math.max(0, Math.min(1.6, settings.stereoWidthAmount / 100));
  let sumMidSq = 0;
  let sumSideSq = 0;
  const stride = Math.max(1, Math.floor(len / 50000));
  for (let i = 0; i < len; i += stride) {
    sumMidSq += mid[i] * mid[i];
    sumSideSq += side[i] * side[i];
  }
  const currentRatio = Math.sqrt(sumSideSq / Math.max(sumMidSq, 1e-12));
  const maxSafeFactor = currentRatio > 0.01 ? Math.min(widthFactor, 0.85 / currentRatio) : widthFactor;
  const finalWidth = Math.max(0, Math.min(widthFactor, Math.max(1.0, maxSafeFactor)));

  for (let i = 0; i < len; i++) {
    const s = side[i] * finalWidth;
    chL[i] = mid[i] + s;
    chR[i] = mid[i] - s;
  }

  // If user enabled L/R auto-centering, neutralize any residual L/R drift exposed after bass mono-ing
  if (Math.abs(settings.lrBalanceTrimDb || 0) >= 0.5) {
    let sqL = 0;
    let sqR = 0;
    for (let i = 0; i < len; i += stride) {
      sqL += chL[i] * chL[i];
      sqR += chR[i] * chR[i];
    }
    if (sqL > 1e-12 && sqR > 1e-12) {
      const residualDb = 10 * Math.log10(sqL / sqR);
      const corrDb = Math.max(-4.5, Math.min(4.5, residualDb)) * 0.5;
      const gL = DB_TO_LIN(-corrDb);
      const gR = DB_TO_LIN(corrDb);
      for (let i = 0; i < len; i++) {
        chL[i] *= gL;
        chR[i] *= gR;
      }
    }
  }
}

// --- Stage 8: True Multi-Band Harmonic Exciter (Sub Warmth 40-90 Hz + Air Sheen 8-16 kHz) ---

function applyMultiBandExciter(
  channels: [Float32Array, Float32Array],
  sampleRate: number,
  settings: MasteringSettings
): void {
  const { subWarmth, airSheen } = settings.exciter;
  if (subWarmth <= 0.5 && airSheen <= 0.5) return;

  const subMix = (Math.min(100, subWarmth) / 100) * 0.24;
  const airMix = (Math.min(100, airSheen) / 100) * 0.22;

  const subIsolateLP = designLowPass(sampleRate, 95, Math.SQRT1_2);
  const subIsolateHP = designHighPass(sampleRate, 38, Math.SQRT1_2);
  const subHarmonicBP1 = designHighPass(sampleRate, 80, Math.SQRT1_2);
  const subHarmonicBP2 = designLowPass(sampleRate, 260, Math.SQRT1_2);

  const airHP = designHighPass(sampleRate, 7500, Math.SQRT1_2);

  for (let ch = 0; ch < 2; ch++) {
    const data = channels[ch];
    const len = data.length;

    if (subMix > 0.001) {
      const subBand = filterCopy(data, subIsolateLP);
      filterInPlace(subBand, subIsolateHP);
      const harm = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        const x = subBand[i] * 2.6;
        // Generate musical 2nd + 3rd harmonics (even + odd warmth) for small-speaker bass translation
        harm[i] = Math.tanh(x) + 0.35 * (x * x - 0.1 * Math.abs(x));
      }
      filterInPlace(harm, subHarmonicBP1);
      filterInPlace(harm, subHarmonicBP2);
      for (let i = 0; i < len; i++) {
        data[i] += harm[i] * subMix;
      }
    }

    if (airMix > 0.001) {
      const airBand = filterCopy(data, airHP);
      const shimmer = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        const x = airBand[i] * 2.8;
        shimmer[i] = Math.tanh(x + 0.15 * x * x) / 2.2;
      }
      filterInPlace(shimmer, airHP);
      for (let i = 0; i < len; i++) {
        data[i] += shimmer[i] * airMix;
      }
    }
  }
}

// --- Stage 9: 4x Oversampled Analog Saturation (Polyphase Windowed-Sinc FIR) + Bus Glue ---

function buildPolyphaseSincKernel4x(halfTaps = 15): Float32Array {
  // 31-tap Blackman-windowed lowpass sinc kernel at 4x rate (cutoff = 0.225 * fs_4x = 0.90 * Nyquist)
  const taps = halfTaps * 2 + 1;
  const h = new Float32Array(taps);
  const fc = 0.225;
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const m = i - halfTaps;
    const sinc = m === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * m) / (Math.PI * m);
    const blackman =
      0.42 -
      0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) +
      0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
    h[i] = sinc * blackman;
    sum += h[i];
  }
  const invSum = 1 / sum;
  for (let i = 0; i < taps; i++) h[i] *= invSum;
  return h;
}

const FIR_4X_KERNEL = buildPolyphaseSincKernel4x(15);

function shapeSample(x: number, drive: number, flavor: SaturationFlavor): number {
  switch (flavor) {
    case 'tube': {
      const biased = x * drive + 0.08 * (drive - 1);
      const shaped = Math.tanh(biased) - Math.tanh(0.08 * (drive - 1));
      return shaped / Math.tanh(drive);
    }
    case 'transformer': {
      const d = x * drive;
      return ((d / (1 + 0.35 * Math.abs(d) + 0.15 * d * d)) * 1.5) / drive;
    }
    case 'digital': {
      const d = x * drive;
      const absD = Math.abs(d);
      const knee = 0.72;
      if (absD <= knee) return d / drive;
      const excess = absD - knee;
      const clipped = knee + (1 - knee) * Math.tanh(excess / (1 - knee));
      return (Math.sign(d) * clipped) / Math.min(drive, 1.35);
    }
    case 'tape':
    default: {
      const d = x * drive;
      return Math.tanh(d) / Math.tanh(drive);
    }
  }
}

/**
 * True 4x Oversampled Analog Saturation using 31-tap Polyphase Sinc FIR interpolation & decimation.
 * Eliminates upper-mid digital aliasing even under aggressive clipping.
 */
function apply4xOversampledSaturation(
  channels: [Float32Array, Float32Array],
  sampleRate: number,
  settings: MasteringSettings
): void {
  const amount = Math.max(0, Math.min(100, settings.saturation?.amount || 0));
  if (amount <= 0.5) return;

  const flavor: SaturationFlavor = settings.saturation.flavor || 'tape';
  const wet = (amount / 100) * 0.55;
  const drive = 1.0 + (amount / 100) * 2.4;
  const dcBlock = designHighPass(sampleRate, 14, Math.SQRT1_2);

  // Split 31-tap FIR into 4 polyphase sub-filters for ultra-fast 4x interpolation & decimation
  const halfTaps = 15;
  const taps = FIR_4X_KERNEL.length;
  const subFilters: Float32Array[] = [0, 1, 2, 3].map((phase) => {
    const coeffs: number[] = [];
    for (let k = phase; k < taps; k += 4) coeffs.push(FIR_4X_KERNEL[k] * 4);
    return new Float32Array(coeffs);
  });

  for (let ch = 0; ch < 2; ch++) {
    const data = channels[ch];
    const len = data.length;
    const upLen = len * 4;
    const up = new Float32Array(upLen);

    // 4x Polyphase FIR Upsample + Nonlinear Analog Waveshaping at 4x sample rate
    for (let i = 0; i < len; i++) {
      for (let p = 0; p < 4; p++) {
        const sf = subFilters[p];
        let acc = 0;
        const baseIdx = i - 4;
        for (let k = 0; k < sf.length; k++) {
          const idx = baseIdx + k;
          if (idx >= 0 && idx < len) {
            acc += data[idx] * sf[k];
          }
        }
        up[i * 4 + p] = shapeSample(acc, drive, flavor);
      }
    }

    // Anti-aliasing FIR Decimation (4x -> 1x) with exact group-delay alignment
    const wetBuf = new Float32Array(len);
    let drySq = 0;
    let wetSq = 0;

    for (let i = 0; i < len; i++) {
      const center = i * 4;
      let acc = 0;
      for (let t = 0; t < taps; t++) {
        const idx = center + t - halfTaps;
        if (idx >= 0 && idx < upLen) {
          acc += up[idx] * FIR_4X_KERNEL[t];
        }
      }
      wetBuf[i] = acc;
      drySq += data[i] * data[i];
      wetSq += acc * acc;
    }

    filterInPlace(wetBuf, dcBlock);

    const rmsComp = wetSq > 1e-12 ? Math.sqrt(drySq / wetSq) : 1.0;
    const safeComp = Math.max(0.5, Math.min(1.6, rmsComp));

    for (let i = 0; i < len; i++) {
      data[i] = data[i] * (1 - wet) + wetBuf[i] * safeComp * wet;
    }
  }
}

function applyBusGlue(channels: [Float32Array, Float32Array], sampleRate: number): void {
  compressStereoBand(channels[0], channels[1], sampleRate, {
    threshold: -14,
    knee: 10,
    ratio: 1.65,
    attack: 0.022,
    release: 0.14,
    makeupGain: 0.3,
  });
}

// --- Stage 10: Vinyl High-Frequency Sibilance Limiter (Inner-Groove Protection) ---

function applyVinylHfSibilanceLimiter(
  channels: [Float32Array, Float32Array],
  sampleRate: number,
  settings: MasteringSettings
): void {
  if (!settings.vinylMode.enabled) return;
  const amount = Math.max(20, settings.vinylMode.hfDeEssAmount || 45);
  applyDynamicBandCut(channels, sampleRate, 8000, 0.9, amount, 0.18, 7.0, 0.0015, 0.035);
}

// --- Stage 11: 5ms Lookahead 4x True-Peak Brickwall Limiter ---

function applyLookaheadTruePeakLimiter(
  srcL: Float32Array,
  srcR: Float32Array,
  sampleRate: number,
  driveGainLin: number,
  ceilingDb: number,
  lookaheadSec: number,
  baseReleaseSec: number
): [Float32Array, Float32Array] {
  const len = srcL.length;
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);

  const ceilingLin = DB_TO_LIN(Math.min(-0.1, ceilingDb) - 0.05);
  const lookahead = Math.max(8, Math.min(512, Math.round(lookaheadSec * sampleRate)));

  const instPeak = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const l1 = srcL[i] * driveGainLin;
    const r1 = srcR[i] * driveGainLin;
    let p = Math.max(Math.abs(l1), Math.abs(r1));

    if (p > ceilingLin * 0.72 && i >= 1 && i < len - 2) {
      const l0 = srcL[i - 1] * driveGainLin;
      const l2 = srcL[i + 1] * driveGainLin;
      const l3 = srcL[i + 2] * driveGainLin;
      const r0 = srcR[i - 1] * driveGainLin;
      const r2 = srcR[i + 1] * driveGainLin;
      const r3 = srcR[i + 2] * driveGainLin;

      const midL = Math.abs(-0.0625 * (l0 + l3) + 0.5625 * (l1 + l2));
      const midR = Math.abs(-0.0625 * (r0 + r3) + 0.5625 * (r1 + r2));
      if (midL > p) p = midL;
      if (midR > p) p = midR;
    }
    instPeak[i] = p;
  }

  const winMax = new Float32Array(len);
  const deque = new Int32Array(len);
  let head = 0;
  let tail = 0;

  for (let i = len - 1; i >= 0; i--) {
    const val = instPeak[i];
    while (tail > head && instPeak[deque[tail - 1]] <= val) tail--;
    deque[tail++] = i;
    if (deque[head] > i + lookahead) head++;
    winMax[i] = instPeak[deque[head]];
  }

  const attackCoeff = Math.exp(-1 / Math.max(1, lookahead * 0.35));
  const fastRelCoeff = Math.exp(-1 / (Math.max(0.025, baseReleaseSec * 0.55) * sampleRate));
  const slowRelCoeff = Math.exp(-1 / (Math.max(0.14, baseReleaseSec * 2.8) * sampleRate));

  let fastGain = 1.0;
  let slowGain = 1.0;

  for (let i = 0; i < len; i++) {
    const peak = winMax[i];
    const reqGain = peak > ceilingLin ? ceilingLin / peak : 1.0;

    if (reqGain < fastGain) {
      fastGain = Math.min(reqGain, attackCoeff * fastGain + (1 - attackCoeff) * reqGain);
    } else {
      fastGain = fastRelCoeff * fastGain + (1 - fastRelCoeff) * reqGain;
    }

    if (reqGain < slowGain) {
      slowGain = fastRelCoeff * slowGain + (1 - fastRelCoeff) * reqGain;
    } else {
      slowGain = slowRelCoeff * slowGain + (1 - slowRelCoeff) * reqGain;
    }

    const gain = Math.min(fastGain, slowGain, reqGain);
    let l = srcL[i] * driveGainLin * gain;
    let r = srcR[i] * driveGainLin * gain;

    if (Math.abs(l) > ceilingLin) l = Math.sign(l) * ceilingLin;
    if (Math.abs(r) > ceilingLin) r = Math.sign(r) * ceilingLin;

    outL[i] = l;
    outR[i] = r;
  }

  return [outL, outR];
}

/**
 * Pure Float32 Studio Mastering Pipeline (Worker-safe — zero DOM or Web Audio dependencies).
 */
export function masterStereoChannelsSync(
  inputL: Float32Array,
  inputR: Float32Array,
  sampleRate: number,
  rawSettings: MasteringSettings,
  referenceAnalysis?: AudioAnalysis | null,
  onProgress?: ProcessingProgressCallback
): { left: Float32Array; right: Float32Array; analysis: AudioAnalysis } {
  const length = inputL.length;
  let settings = resolveEffectiveSettings(rawSettings);

  const workL = new Float32Array(length);
  const workR = new Float32Array(length);
  workL.set(inputL);
  workR.set(inputR);
  const channels: [Float32Array, Float32Array] = [workL, workR];

  onProgress?.('Measuring ITU-1770 LUFS, True Peak & Mix Health', 10);
  const inputAnalysis = analyzeChannels(channels, sampleRate);

  const effectiveRef = referenceAnalysis || settings.referenceTrackAnalysis;
  const refMatchCfg = settings.referenceMatch || {
    matchEq: true,
    matchLoudness: false,
    matchDynamics: false,
    matchStereoWidth: false,
    matchStrength: 75,
  };
  let matchedTargetLufs: number | null = null;
  if (effectiveRef) {
    const calibrated = calibrateSettingsFromReference(settings, inputAnalysis, effectiveRef);
    settings = calibrated.settings;
    matchedTargetLufs = calibrated.matchedTargetLufs;
  }

  if (
    settings.restoration.deClip > 0 ||
    settings.restoration.deNoise > 0 ||
    settings.restoration.deReverb > 0
  ) {
    onProgress?.('Running corrective restoration (De-Clip / De-Noise / De-Reverb)', 18);
    applyDeClip(channels, settings.restoration.deClip);
    applyDeNoise(channels, sampleRate, settings.restoration.deNoise, inputAnalysis.noiseFloorDb);
    applyDeReverb(channels, sampleRate, settings.restoration.deReverb);
  }

  onProgress?.('Auto gain-staging, L/R centering & 24 dB/oct subsonic HPF', 26);
  applyInputConditioning(channels, sampleRate, settings, inputAnalysis);

  if (effectiveRef && refMatchCfg.matchEq !== false) {
    const refModes = ['7-band FFT EQ'];
    if (refMatchCfg.matchDynamics) refModes.push('PLR Dynamics');
    if (refMatchCfg.matchStereoWidth) refModes.push('Stereo Width');
    if (refMatchCfg.matchLoudness) refModes.push('LUFS');
    onProgress?.(`Applying Smart Reference Match (${refModes.join(' + ')})`, 34);
    applyReferenceSpectralMatching(
      channels,
      sampleRate,
      inputAnalysis,
      effectiveRef,
      refMatchCfg.matchStrength ?? 75
    );
  }

  onProgress?.(
    settings.eqPhaseMode === 'linear'
      ? 'Convolving 513-tap Linear-Phase FIR mastering EQ'
      : 'Sculpting 5-band minimum-phase mastering EQ',
    44
  );
  applyMasteringEQ(channels, sampleRate, settings);

  onProgress?.('Running Dynamic EQ (De-Essing & Boxiness Control)', 52);
  applyDynamicEQ(channels, sampleRate, settings);

  onProgress?.('Processing LR4 Multiband Dynamics & Per-Band Transient Shaper', 62);
  applyMultibandLR4AndTransients(channels, sampleRate, settings);

  onProgress?.('Sculpting Mid/Side EQ, Stereo Width & Elliptical Bass Mono', 72);
  applyMidSideEqAndSculptor(channels, sampleRate, settings);

  onProgress?.('Generating Multi-Band Sub & Air Harmonics (Exciter)', 78);
  applyMultiBandExciter(channels, sampleRate, settings);

  onProgress?.('Applying 4x Polyphase Oversampled Saturation & Bus Glue', 86);
  apply4xOversampledSaturation(channels, sampleRate, settings);
  applyBusGlue(channels, sampleRate);

  if (settings.vinylMode.enabled) {
    onProgress?.('Applying Vinyl Pre-Master HF Sibilance & Lathe Protection', 90);
    applyVinylHfSibilanceLimiter(channels, sampleRate, settings);
  }

  onProgress?.('Calibrating closed-loop LUFS & 4x True-Peak brickwall limiter', 94);
  const baseTargetLufs = parseTargetLufs(settings.loudnessTarget, settings.customLoudnessValue);
  const targetLufs = matchedTargetLufs !== null ? matchedTargetLufs : baseTargetLufs;
  const ceilingDb = Math.max(-3.0, Math.min(-0.1, settings.limiter.threshold || -1.0));
  const preLimiterLufs = computeITU1770Loudness(channels, sampleRate).integratedLufs;

  const userTrimDb = LIN_TO_DB(Math.max(0.5, Math.min(2.0, settings.finalGain || 1.0)));
  let driveDb = Math.max(-18, Math.min(24, targetLufs - preLimiterLufs + userTrimDb));

  let limited: [Float32Array, Float32Array] = [channels[0], channels[1]];
  for (let iter = 0; iter < 3; iter++) {
    limited = applyLookaheadTruePeakLimiter(
      channels[0],
      channels[1],
      sampleRate,
      DB_TO_LIN(driveDb),
      ceilingDb,
      settings.limiter.attack || 0.005,
      settings.limiter.release || 0.085
    );
    const measuredLufs = computeITU1770Loudness(limited, sampleRate).integratedLufs;
    const errorDb = targetLufs + userTrimDb - measuredLufs;
    if (Math.abs(errorDb) <= 0.25) break;
    driveDb = Math.max(-18, Math.min(26, driveDb + errorDb * 1.15));
  }

  const tpCheck = computeTruePeakLinear(limited);
  const maxAllowedLinear = DB_TO_LIN(ceilingDb);
  if (tpCheck.truePeak > maxAllowedLinear) {
    const trim = maxAllowedLinear / tpCheck.truePeak;
    for (let i = 0; i < length; i++) {
      limited[0][i] *= trim;
      limited[1][i] *= trim;
    }
  }

  onProgress?.('Verifying final broadcast telemetry', 99);
  const finalAnalysis = analyzeChannels(limited, sampleRate);
  onProgress?.('Master complete', 100);

  return { left: limited[0], right: limited[1], analysis: finalAnalysis };
}

/**
 * Stem-Specific Bus Processing DSP applied per stem role before stereo summing:
 * - vocals: 95 Hz rumble HPF, dynamic 6.5 kHz de-esser, 3.2 kHz presence + 10.5 kHz air lift, optical leveling
 * - drums: transient punch shaper, 320 Hz boxiness scoop, VCA bus glue compression
 * - bass: 48 dB/oct elliptical mono lock below 150 Hz, 4:1 sub compression, 45-90 Hz phone-speaker warmth
 * - instruments/other: 110 Hz HPF, Mid vocal-pocket dip (2.5 kHz), Side 9 kHz shimmer + stereo widening
 */
export function processStemBusChannels(
  inputL: Float32Array,
  inputR: Float32Array,
  sampleRate: number,
  stemType: StemType,
  intensityPct = 65
): [Float32Array, Float32Array] {
  const len = inputL.length;
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);
  outL.set(inputL);
  outR.set(inputR);

  const amt = Math.max(0, Math.min(1, intensityPct / 100));
  if (amt <= 0.01) return [outL, outR];
  const pair: [Float32Array, Float32Array] = [outL, outR];

  switch (stemType) {
    case 'vocals': {
      // 1. Sub-rumble HPF at 95 Hz (24 dB/oct)
      const hp1 = designHighPass(sampleRate, 95, 0.5411961);
      const hp2 = designHighPass(sampleRate, 95, 1.3065630);
      filterInPlace(outL, hp1);
      filterInPlace(outL, hp2);
      filterInPlace(outR, hp1);
      filterInPlace(outR, hp2);

      // 2. Dynamic vocal de-esser (5-8 kHz centered at 6.5 kHz)
      applyDynamicBandCut(pair, sampleRate, 6500, 1.5, amt * 80, 0.24, 5.5, 0.002, 0.045);

      // 3. Vocal presence lift (+2.2 dB @ 3.2 kHz) & silky air (+1.5 dB @ 10.5 kHz)
      const pres = designPeaking(sampleRate, 3200, 2.2 * amt, 1.15);
      const air = designHighShelf(sampleRate, 10500, 1.5 * amt, 0.75);
      filterInPlace(outL, pres);
      filterInPlace(outR, pres);
      filterInPlace(outL, air);
      filterInPlace(outR, air);

      // 4. Smooth optical-style vocal leveling compressor
      compressStereoBand(outL, outR, sampleRate, {
        threshold: -20,
        knee: 10,
        ratio: 1 + 1.8 * amt,
        attack: 0.012,
        release: 0.11,
        makeupGain: 0.8 * amt,
      });
      break;
    }

    case 'drums': {
      // 1. Transient snap enhancement for kick/snare/rimshot attack
      applyBandTransientShaper(outL, outR, sampleRate, 38 * amt, -8 * amt);

      // 2. Clean 320 Hz boxiness scoop + 65 Hz punch shelf
      const scoop = designPeaking(sampleRate, 320, -1.6 * amt, 1.3);
      const punch = designPeaking(sampleRate, 70, 1.4 * amt, 1.0);
      filterInPlace(outL, scoop);
      filterInPlace(outR, scoop);
      filterInPlace(outL, punch);
      filterInPlace(outR, punch);

      // 3. VCA drum bus glue (24 ms attack preserves initial transient)
      compressStereoBand(outL, outR, sampleRate, {
        threshold: -18,
        knee: 6,
        ratio: 1 + 2.4 * amt,
        attack: 0.024,
        release: 0.095,
        makeupGain: 1.0 * amt,
      });
      break;
    }

    case 'bass': {
      // 1. 48 dB/oct Elliptical Mono-Lock below 150 Hz for dead-center club log-drums & 808s
      const mid = new Float32Array(len);
      const side = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        mid[i] = 0.5 * (outL[i] + outR[i]);
        side[i] = 0.5 * (outL[i] - outR[i]);
      }
      const hpfA = designHighPass(sampleRate, 150, 0.5411961);
      const hpfB = designHighPass(sampleRate, 150, 1.3065630);
      filterInPlace(side, hpfA);
      filterInPlace(side, hpfB);
      filterInPlace(side, hpfA);
      filterInPlace(side, hpfB);
      const sideScale = Math.max(0.1, 1 - 0.5 * amt);
      for (let i = 0; i < len; i++) {
        const s = side[i] * sideScale;
        outL[i] = mid[i] + s;
        outR[i] = mid[i] - s;
      }

      // 2. Tight 4:1 sub-bass leveling compression
      compressStereoBand(outL, outR, sampleRate, {
        threshold: -20,
        knee: 6,
        ratio: 1 + 3.2 * amt,
        attack: 0.018,
        release: 0.12,
        makeupGain: 1.1 * amt,
      });

      // 3. Musical 2nd/3rd sub harmonics (45-95 Hz -> 90-260 Hz) for phone-speaker translation
      const subLP = designLowPass(sampleRate, 95, Math.SQRT1_2);
      const subHP = designHighPass(sampleRate, 40, Math.SQRT1_2);
      const harmHP = designHighPass(sampleRate, 85, Math.SQRT1_2);
      const harmLP = designLowPass(sampleRate, 260, Math.SQRT1_2);
      const harmMix = 0.22 * amt;
      for (let ch = 0; ch < 2; ch++) {
        const d = pair[ch];
        const sub = filterCopy(d, subLP);
        filterInPlace(sub, subHP);
        const harm = new Float32Array(len);
        for (let i = 0; i < len; i++) {
          const x = sub[i] * 2.5;
          harm[i] = Math.tanh(x) + 0.3 * (x * x);
        }
        filterInPlace(harm, harmHP);
        filterInPlace(harm, harmLP);
        for (let i = 0; i < len; i++) d[i] += harm[i] * harmMix;
      }
      break;
    }

    case 'instruments':
    case 'other':
    default: {
      // 1. Clean 110 Hz HPF so synths/guitars don't fight the bass stem
      const hp = designHighPass(sampleRate, 110, Math.SQRT1_2);
      filterInPlace(outL, hp);
      filterInPlace(outR, hp);

      // 2. Mid/Side carve: gentle -1.5 dB vocal pocket @ 2.5 kHz in Mid + wide +2.0 dB shimmer @ 9 kHz in Side
      const mid = new Float32Array(len);
      const side = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        mid[i] = 0.5 * (outL[i] + outR[i]);
        side[i] = 0.5 * (outL[i] - outR[i]);
      }
      filterInPlace(mid, designPeaking(sampleRate, 2500, -1.5 * amt, 1.1));
      filterInPlace(side, designHighShelf(sampleRate, 9000, 2.0 * amt, 0.75));

      const widen = 1 + 0.25 * amt;
      for (let i = 0; i < len; i++) {
        const s = side[i] * widen;
        outL[i] = mid[i] + s;
        outR[i] = mid[i] - s;
      }
      break;
    }
  }

  return [outL, outR];
}
