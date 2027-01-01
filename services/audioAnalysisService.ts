import { AudioAnalysis, MixHealthIssue, MixHealthReport, SpectralBands } from '../types';

/**
 * Biquad filter structure (Direct Form II Transposed)
 */
interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function applyBiquadCopy(input: Float32Array, c: BiquadCoeffs): Float32Array {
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

function designLowPassBiquad(fs: number, fc: number, Q = Math.SQRT1_2): BiquadCoeffs {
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

/**
 * Exact ITU-R BS.1770-4 K-weighting stage 1 (Pre-filter: +4dB high shelf at ~1681.97 Hz)
 */
function getKWeightingPreFilter(sampleRate: number): BiquadCoeffs {
  const db = 3.999843853973347;
  const f0 = 1681.974450955533;
  const Q = 0.7071752369554196;
  const K = Math.tan((Math.PI * f0) / sampleRate);
  const Vh = Math.pow(10, db / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const a0 = 1 + K / Q + K * K;
  return {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  };
}

/**
 * Exact ITU-R BS.1770-4 K-weighting stage 2 (RLB high-pass filter at ~38.135 Hz)
 */
function getKWeightingRLBFilter(sampleRate: number): BiquadCoeffs {
  const f0 = 38.13547087602444;
  const Q = 0.5003270373238773;
  const K = Math.tan((Math.PI * f0) / sampleRate);
  const a0 = 1 + K / Q + K * K;
  return {
    b0: 1 / a0,
    b1: -2 / a0,
    b2: 1 / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  };
}

/**
 * In-place Radix-2 Cooley-Tukey FFT (supports both forward and inverse via `inverse` flag).
 */
export function fftRadix2(real: Float32Array, imag: Float32Array, inverse = false): void {
  const n = real.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
  }

  const dir = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (dir * 2 * Math.PI) / len;
    const wLenR = Math.cos(ang);
    const wLenI = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wR = 1;
      let wI = 0;
      for (let j = 0; j < half; j++) {
        const uR = real[i + j];
        const uI = imag[i + j];
        const vR = real[i + j + half] * wR - imag[i + j + half] * wI;
        const vI = real[i + j + half] * wI + imag[i + j + half] * wR;
        real[i + j] = uR + vR;
        imag[i + j] = uI + vI;
        real[i + j + half] = uR - vR;
        imag[i + j + half] = uI - vI;
        const nextWR = wR * wLenR - wI * wLenI;
        wI = wR * wLenI + wI * wLenR;
        wR = nextWR;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      real[i] *= invN;
      imag[i] *= invN;
    }
  }
}

// --- 128-Tap (32 Taps/Phase) 4x Oversampling Kaiser Polyphase Sinc True-Peak Filter ---
// Matches ITU-R BS.1770-4 / EBU R128 / FFmpeg libswresample (filter_size=32, Kaiser beta=9)
// flat across the full audio passband up to Nyquist without high-frequency roll-off.
const TP_TAPS_PER_PHASE = 32;
const TP_HALF_TAP_OFFSET = 15; // indices i-15 .. i+16

function besselI0(x: number): number {
  let sum = 1.0;
  let term = 1.0;
  const x2Over4 = (x * x) * 0.25;
  for (let k = 1; k <= 20; k++) {
    term *= x2Over4 / (k * k);
    sum += term;
  }
  return sum;
}

function buildTruePeakPhase(frac: number): Float32Array {
  const beta = 9.0;
  const invI0 = 1.0 / besselI0(beta);
  const coeffs = new Float32Array(TP_TAPS_PER_PHASE);
  let sum = 0;
  for (let k = 0; k < TP_TAPS_PER_PHASE; k++) {
    const n = k - TP_HALF_TAP_OFFSET - frac; // distance from fractional sample position
    const sinc = Math.abs(n) < 1e-9 ? 1.0 : Math.sin(Math.PI * n) / (Math.PI * n);
    // Kaiser window (beta = 9, >90 dB stopband attenuation, ultra-narrow mainlobe)
    const r = (2 * (k - frac)) / (TP_TAPS_PER_PHASE - 1) - 1;
    const w = Math.abs(r) <= 1 ? besselI0(beta * Math.sqrt(Math.max(0, 1 - r * r))) * invI0 : 0;
    coeffs[k] = sinc * w;
    sum += coeffs[k];
  }
  const inv = sum !== 0 ? 1 / sum : 1;
  for (let k = 0; k < TP_TAPS_PER_PHASE; k++) coeffs[k] *= inv;
  return coeffs;
}

export const TRUE_PEAK_4X_PHASES: [Float32Array, Float32Array, Float32Array] = [
  buildTruePeakPhase(0.25),
  buildTruePeakPhase(0.5),
  buildTruePeakPhase(0.75),
];

// Additional 8x odd-eighth phases (0.125, 0.375, 0.625, 0.875) used only on top peak candidates
// to eliminate the ~0.15 dB inter-phase ripple when FFmpeg ebur128 resamples 44.1 kHz -> 192 kHz.
const TRUE_PEAK_8X_ODD_PHASES: [Float32Array, Float32Array, Float32Array, Float32Array] = [
  buildTruePeakPhase(0.125),
  buildTruePeakPhase(0.375),
  buildTruePeakPhase(0.625),
  buildTruePeakPhase(0.875),
];

/**
 * Computes exact 4x polyphase FIR true peak (phases 0.00, 0.25, 0.50, 0.75) in interval [i, i+1).
 * Zero heap allocation; safe for both metering and lookahead brickwall limiting.
 */
export function computePolyphaseTruePeak4xAt(
  data: Float32Array,
  i: number,
  gain = 1.0
): number {
  const len = data.length;
  const p1 = TRUE_PEAK_4X_PHASES[0];
  const p2 = TRUE_PEAK_4X_PHASES[1];
  const p3 = TRUE_PEAK_4X_PHASES[2];

  let maxPeak = Math.abs(data[i] * gain);
  let acc1 = 0;
  let acc2 = 0;
  let acc3 = 0;

  const base = i - TP_HALF_TAP_OFFSET;
  if (base >= 0 && base + TP_TAPS_PER_PHASE <= len) {
    for (let k = 0; k < TP_TAPS_PER_PHASE; k++) {
      const s = data[base + k];
      acc1 += s * p1[k];
      acc2 += s * p2[k];
      acc3 += s * p3[k];
    }
  } else {
    for (let k = 0; k < TP_TAPS_PER_PHASE; k++) {
      const idx = base + k;
      if (idx >= 0 && idx < len) {
        const s = data[idx];
        acc1 += s * p1[k];
        acc2 += s * p2[k];
        acc3 += s * p3[k];
      }
    }
  }

  const a1 = Math.abs(acc1 * gain);
  const a2 = Math.abs(acc2 * gain);
  const a3 = Math.abs(acc3 * gain);
  if (a1 > maxPeak) maxPeak = a1;
  if (a2 > maxPeak) maxPeak = a2;
  if (a3 > maxPeak) maxPeak = a3;
  return maxPeak;
}

function computePolyphaseTruePeak8xOddAt(data: Float32Array, i: number): number {
  const len = data.length;
  const o1 = TRUE_PEAK_8X_ODD_PHASES[0];
  const o2 = TRUE_PEAK_8X_ODD_PHASES[1];
  const o3 = TRUE_PEAK_8X_ODD_PHASES[2];
  const o4 = TRUE_PEAK_8X_ODD_PHASES[3];
  let acc1 = 0;
  let acc2 = 0;
  let acc3 = 0;
  let acc4 = 0;
  const base = i - TP_HALF_TAP_OFFSET;
  if (base >= 0 && base + TP_TAPS_PER_PHASE <= len) {
    for (let k = 0; k < TP_TAPS_PER_PHASE; k++) {
      const s = data[base + k];
      acc1 += s * o1[k];
      acc2 += s * o2[k];
      acc3 += s * o3[k];
      acc4 += s * o4[k];
    }
  } else {
    for (let k = 0; k < TP_TAPS_PER_PHASE; k++) {
      const idx = base + k;
      if (idx >= 0 && idx < len) {
        const s = data[idx];
        acc1 += s * o1[k];
        acc2 += s * o2[k];
        acc3 += s * o3[k];
        acc4 += s * o4[k];
      }
    }
  }
  const a1 = Math.abs(acc1);
  const a2 = Math.abs(acc2);
  const a3 = Math.abs(acc3);
  const a4 = Math.abs(acc4);
  return Math.max(a1, a2, a3, a4);
}

/**
 * 4x/8x oversampled True Peak detector using a 128-tap (32-tap x 4-phase) Kaiser polyphase FIR interpolator
 * with 8x odd-eighth verification on peak candidates for strict EBU R128 / FFmpeg ebur128 parity.
 */
export function computeTruePeakLinear(channels: Float32Array[]): {
  truePeak: number;
  samplePeak: number;
  clippedSamples: number;
} {
  let samplePeak = 0;
  let truePeak = 0;
  let clippedSamples = 0;

  for (let ch = 0; ch < channels.length; ch++) {
    const data = channels[ch];
    const len = data.length;
    let consecutiveClips = 0;

    for (let i = 0; i < len; i++) {
      const v = Math.abs(data[i]);
      if (v > samplePeak) samplePeak = v;
      if (v >= 0.9985) {
        consecutiveClips++;
        if (consecutiveClips >= 2) clippedSamples++;
      } else {
        consecutiveClips = 0;
      }
    }

    // Screen using 4-neighbor window [i-1 .. i+2] so high-frequency zero-crossings are never skipped
    const threshold = Math.max(0.12, samplePeak * 0.42);
    truePeak = Math.max(truePeak, samplePeak);

    for (let i = 0; i < len - 1; i++) {
      const s0 = i > 0 ? Math.abs(data[i - 1]) : 0;
      const s1 = Math.abs(data[i]);
      const s2 = Math.abs(data[i + 1]);
      const s3 = i + 2 < len ? Math.abs(data[i + 2]) : 0;
      if (s0 < threshold && s1 < threshold && s2 < threshold && s3 < threshold) continue;

      const tp4 = computePolyphaseTruePeak4xAt(data, i, 1.0);
      if (tp4 > truePeak * 0.92) {
        const tp8 = computePolyphaseTruePeak8xOddAt(data, i);
        const tp = tp8 > tp4 ? tp8 : tp4;
        if (tp > truePeak) truePeak = tp;
      } else if (tp4 > truePeak) {
        truePeak = tp4;
      }
    }
  }

  return { truePeak, samplePeak, clippedSamples };
}

/**
 * Full ITU-R BS.1770-4 Integrated LUFS, Short-Term Max LUFS (3s), and Loudness Range (LRA).
 * Streams K-weighting directly into 100ms buckets with zero full-track buffer allocations.
 */
export function computeITU1770Loudness(
  channels: Float32Array[],
  sampleRate: number
): { integratedLufs: number; shortTermMaxLufs: number; loudnessRange: number } {
  const numCh = Math.min(channels.length, 2);
  const length = channels[0]?.length || 0;
  if (length === 0) {
    return { integratedLufs: -70, shortTermMaxLufs: -70, loudnessRange: 0 };
  }

  const pre = getKWeightingPreFilter(sampleRate);
  const rlb = getKWeightingRLBFilter(sampleRate);

  const hopSize = Math.max(1, Math.round(0.1 * sampleRate));
  const blockHops = 4; // 400 ms = 4 x 100 ms hops
  const blockSize = hopSize * blockHops;
  const numHops = Math.floor(length / hopSize);

  const blockMeans: number[] = [];

  if (numHops < blockHops) {
    let meanSum = 0;
    for (let ch = 0; ch < numCh; ch++) {
      const src = channels[ch];
      let z1a = 0, z2a = 0, z1b = 0, z2b = 0;
      let sq = 0;
      for (let i = 0; i < length; i++) {
        const x = src[i];
        const y1 = pre.b0 * x + z1a;
        z1a = pre.b1 * x - pre.a1 * y1 + z2a;
        z2a = pre.b2 * x - pre.a2 * y1;
        const y2 = rlb.b0 * y1 + z1b;
        z1b = rlb.b1 * y1 - rlb.a1 * y2 + z2b;
        z2b = rlb.b2 * y1 - rlb.a2 * y2;
        sq += y2 * y2;
      }
      meanSum += sq / length;
    }
    blockMeans.push(meanSum);
  } else {
    // Accumulate K-weighted squared energy per 100ms hop across channels (uses only ~20 KB for a 4-min song)
    const hopEnergy = new Float64Array(numHops);
    for (let ch = 0; ch < numCh; ch++) {
      const src = channels[ch];
      let z1a = 0, z2a = 0, z1b = 0, z2b = 0;
      const { b0: pb0, b1: pb1, b2: pb2, a1: pa1, a2: pa2 } = pre;
      const { b0: rb0, b1: rb1, b2: rb2, a1: ra1, a2: ra2 } = rlb;

      for (let h = 0; h < numHops; h++) {
        const start = h * hopSize;
        const end = start + hopSize;
        let sq = 0;
        for (let i = start; i < end; i++) {
          const x = src[i];
          const y1 = pb0 * x + z1a;
          z1a = pb1 * x - pa1 * y1 + z2a;
          z2a = pb2 * x - pa2 * y1;
          const y2 = rb0 * y1 + z1b;
          z1b = rb1 * y1 - ra1 * y2 + z2b;
          z2b = rb2 * y1 - ra2 * y2;
          sq += y2 * y2;
        }
        hopEnergy[h] += sq;
      }
    }

    let rolling = hopEnergy[0] + hopEnergy[1] + hopEnergy[2] + hopEnergy[3];
    blockMeans.push(rolling / blockSize);
    for (let h = blockHops; h < numHops; h++) {
      rolling += hopEnergy[h] - hopEnergy[h - blockHops];
      blockMeans.push(rolling / blockSize);
    }
  }

  const absGateLinear = Math.pow(10, (-70 + 0.691) / 10);
  const aboveAbs = blockMeans.filter((z) => z > absGateLinear);
  if (aboveAbs.length === 0) {
    return { integratedLufs: -70, shortTermMaxLufs: -70, loudnessRange: 0 };
  }

  const avgAbs = aboveAbs.reduce((a, b) => a + b, 0) / aboveAbs.length;
  const ungatedLufs = -0.691 + 10 * Math.log10(Math.max(avgAbs, 1e-12));

  const relGateLinear = Math.pow(10, (ungatedLufs - 10 + 0.691) / 10);
  const aboveRel = aboveAbs.filter((z) => z > relGateLinear);
  const finalBlocks = aboveRel.length > 0 ? aboveRel : aboveAbs;
  const avgRel = finalBlocks.reduce((a, b) => a + b, 0) / finalBlocks.length;
  const integratedLufs = -0.691 + 10 * Math.log10(Math.max(avgRel, 1e-12));

  const stHopCount = 30;
  const stLufsList: number[] = [];
  if (blockMeans.length >= stHopCount) {
    for (let i = 0; i <= blockMeans.length - stHopCount; i += 3) {
      let sum = 0;
      for (let k = 0; k < stHopCount; k++) sum += blockMeans[i + k];
      const stMean = sum / stHopCount;
      if (stMean > absGateLinear) {
        stLufsList.push(-0.691 + 10 * Math.log10(stMean));
      }
    }
  } else {
    stLufsList.push(integratedLufs);
  }

  let shortTermMaxLufs = integratedLufs;
  let loudnessRange = 0;
  if (stLufsList.length > 0) {
    shortTermMaxLufs = Math.max(...stLufsList);
    const lraFiltered = stLufsList.filter((v) => v >= integratedLufs - 20).sort((a, b) => a - b);
    if (lraFiltered.length >= 2) {
      const p10 = lraFiltered[Math.floor(lraFiltered.length * 0.1)];
      const p95 = lraFiltered[Math.min(lraFiltered.length - 1, Math.floor(lraFiltered.length * 0.95))];
      loudnessRange = Math.max(0, p95 - p10);
    }
  }

  return { integratedLufs, shortTermMaxLufs, loudnessRange };
}

/**
 * Real 4096-point Hann-windowed Welch PSD across 7 musical frequency bands + sub-30Hz rumble detector.
 */
export function computeSpectralBalanceWithRumble(
  channels: Float32Array[],
  sampleRate: number
): { bands: SpectralBands; sub30HzRumbleRatio: number } {
  const fftSize = 4096;
  const half = fftSize >> 1;
  const ch0 = channels[0];
  const ch1 = channels.length > 1 ? channels[1] : ch0;
  const len = ch0.length;

  const hann = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }

  const numFrames = len <= fftSize ? 1 : Math.min(24, Math.max(6, Math.floor(len / fftSize)));
  const psd = new Float64Array(half);
  const real = new Float32Array(fftSize);
  const imag = new Float32Array(fftSize);

  for (let f = 0; f < numFrames; f++) {
    const start = numFrames === 1 ? 0 : Math.floor(((len - fftSize) * f) / (numFrames - 1));
    real.fill(0);
    imag.fill(0);
    for (let i = 0; i < fftSize && start + i < len; i++) {
      real[i] = 0.5 * (ch0[start + i] + ch1[start + i]) * hann[i];
    }
    fftRadix2(real, imag);
    for (let b = 1; b < half; b++) {
      psd[b] += real[b] * real[b] + imag[b] * imag[b];
    }
  }

  const hzPerBin = sampleRate / fftSize;
  const bandEnergy = (loHz: number, hiHz: number): number => {
    const bStart = Math.max(1, Math.floor(loHz / hzPerBin));
    const bEnd = Math.min(half - 1, Math.ceil(hiHz / hzPerBin));
    let sum = 0;
    let count = 0;
    for (let b = bStart; b <= bEnd; b++) {
      sum += psd[b];
      count++;
    }
    return count > 0 ? Math.sqrt(sum / numFrames) : 0;
  };

  const rumbleEnergy = bandEnergy(8, 30);
  const usableBassEnergy = bandEnergy(30, 120);
  const sub30HzRumbleRatio = parseFloat(
    (rumbleEnergy / Math.max(1e-6, usableBassEnergy)).toFixed(3)
  );

  const raw = {
    sub: bandEnergy(20, 60),
    bass: bandEnergy(60, 160),
    lowMid: bandEnergy(160, 400),
    mid: bandEnergy(400, 1200),
    upperMid: bandEnergy(1200, 3500),
    presence: bandEnergy(3500, 8000),
    air: bandEnergy(8000, 20000),
  };

  const total = Math.max(
    1e-9,
    raw.sub + raw.bass + raw.lowMid + raw.mid + raw.upperMid + raw.presence + raw.air
  );
  const norm = {
    sub: parseFloat((raw.sub / total).toFixed(4)),
    bass: parseFloat((raw.bass / total).toFixed(4)),
    lowMid: parseFloat((raw.lowMid / total).toFixed(4)),
    mid: parseFloat((raw.mid / total).toFixed(4)),
    upperMid: parseFloat((raw.upperMid / total).toFixed(4)),
    presence: parseFloat((raw.presence / total).toFixed(4)),
    air: parseFloat((raw.air / total).toFixed(4)),
  };

  return {
    bands: {
      ...norm,
      low: parseFloat((norm.sub + norm.bass).toFixed(3)),
      high: parseFloat((norm.presence + norm.air).toFixed(3)),
    },
    sub30HzRumbleRatio,
  };
}

export function computeSpectralBalance(channels: Float32Array[], sampleRate: number): SpectralBands {
  return computeSpectralBalanceWithRumble(channels, sampleRate).bands;
}

/**
 * Intelligent Mix-Health Diagnosis:
 * Detects out-of-phase sub bass (<120Hz), excessive sub-30Hz rumble, L/R channel imbalance,
 * digital clipping, and over-compressed mixes, producing actionable one-click Auto-Fix metrics.
 */
export function diagnoseMixHealth(
  channels: Float32Array[],
  sampleRate: number,
  metrics: {
    integratedLufs: number;
    truePeakDb: number;
    dynamicRange: number;
    clippedSamples: number;
    lrBalanceDb: number;
    sub30HzRumbleRatio: number;
  }
): MixHealthReport {
  const numCh = channels.length;
  const chL = channels[0];
  const chR = numCh > 1 ? channels[1] : chL;

  // Measure sub-bass (<120 Hz) stereo phase correlation on a representative 4-second slice for speed
  let subBassCorrelation = 1.0;
  if (numCh > 1 && chL.length > 0) {
    const sliceLen = Math.min(chL.length, sampleRate * 4);
    const start = Math.max(0, Math.floor((chL.length - sliceLen) / 2));
    const lp = designLowPassBiquad(sampleRate, 120, Math.SQRT1_2);
    const subL = applyBiquadCopy(chL.subarray(start, start + sliceLen), lp);
    const subR = applyBiquadCopy(chR.subarray(start, start + sliceLen), lp);

    let sLR = 0;
    let sLL = 0;
    let sRR = 0;
    for (let i = 0; i < sliceLen; i++) {
      sLR += subL[i] * subR[i];
      sLL += subL[i] * subL[i];
      sRR += subR[i] * subR[i];
    }
    const denom = Math.sqrt(sLL * sRR);
    if (denom > 1e-10) {
      subBassCorrelation = sLR / denom;
    }
  }

  const issues: MixHealthIssue[] = [];
  let penalty = 0;

  // 1. Out-of-phase or overly wide sub-bass
  if (numCh > 1 && subBassCorrelation < 0.65) {
    const critical = subBassCorrelation < 0.2;
    penalty += critical ? 28 : 14;
    issues.push({
      id: 'sub-phase',
      title: critical ? 'Out-of-phase sub bass (<120 Hz)' : 'Wide stereo bass (<120 Hz)',
      detail: `Sub-bass correlation is ${subBassCorrelation.toFixed(2)}. Club subs and mono speakers will lose low-end punch.`,
      severity: critical ? 'critical' : 'warning',
      autoFixLabel: 'Enable 135 Hz Elliptical Bass Mono',
    });
  }

  // 2. Excessive sub-30 Hz rumble
  if (metrics.sub30HzRumbleRatio > 0.32) {
    penalty += 15;
    issues.push({
      id: 'sub-rumble',
      title: 'Excessive sub-30 Hz rumble',
      detail: `Sub-30 Hz energy is ${(metrics.sub30HzRumbleRatio * 100).toFixed(0)}% of bass energy, stealing headroom from the limiter.`,
      severity: 'warning',
      autoFixLabel: 'Engage 32 Hz 24 dB/oct Butterworth HPF',
    });
  }

  // 3. L/R channel imbalance
  if (numCh > 1 && Math.abs(metrics.lrBalanceDb) >= 0.8) {
    const heavier = metrics.lrBalanceDb > 0 ? 'Left' : 'Right';
    penalty += Math.abs(metrics.lrBalanceDb) > 2.0 ? 20 : 10;
    issues.push({
      id: 'lr-imbalance',
      title: `L/R stereo balance drift (${Math.abs(metrics.lrBalanceDb).toFixed(1)} dB ${heavier})`,
      detail: `${heavier} channel is consistently louder than the opposite channel across the mix.`,
      severity: Math.abs(metrics.lrBalanceDb) > 2.0 ? 'critical' : 'warning',
      autoFixLabel: `Auto-center L/R trim (${metrics.lrBalanceDb > 0 ? '+' : ''}${metrics.lrBalanceDb.toFixed(1)} dB)`,
    });
  }

  // 4. Digital Clipping / Insufficient Headroom
  if (metrics.clippedSamples > 25 || metrics.truePeakDb > -0.2) {
    penalty += metrics.clippedSamples > 100 ? 25 : 14;
    issues.push({
      id: 'clipping',
      title: metrics.clippedSamples > 25 ? `Digital clipping (${metrics.clippedSamples} samples)` : 'No pre-master headroom',
      detail: `Input peaks reach ${metrics.truePeakDb.toFixed(1)} dBTP. De-clipping and input gain-staging will restore transient clarity.`,
      severity: metrics.clippedSamples > 100 ? 'critical' : 'warning',
      autoFixLabel: 'Enable Cubic De-Clip + Auto Gain-Staging',
    });
  }

  // 5. Over-compressed mix
  if (metrics.dynamicRange < 6.5 && metrics.integratedLufs > -10) {
    penalty += 15;
    issues.push({
      id: 'over-compressed',
      title: 'Heavily compressed mixdown',
      detail: `Dynamic range is ${metrics.dynamicRange.toFixed(1)} dB at ${metrics.integratedLufs.toFixed(1)} LUFS. Use gentle dynamics and subtle transient punch.`,
      severity: 'warning',
      autoFixLabel: 'Ease multiband ratios + restore punch',
    });
  }

  // Optimal analog-style pre-master gain staging targets ~ -18 LUFS while keeping peak <= -3 dBTP
  const targetLufsTrim = -18 - metrics.integratedLufs;
  const maxSafePeakTrim = -3.0 - metrics.truePeakDb;
  const recommendedPreGainDb = parseFloat(
    Math.max(-12, Math.min(12, Math.min(targetLufsTrim, maxSafePeakTrim))).toFixed(1)
  );

  return {
    score: Math.max(20, Math.min(100, Math.round(100 - penalty))),
    lrBalanceDb: parseFloat(metrics.lrBalanceDb.toFixed(2)),
    subBassCorrelation: parseFloat(subBassCorrelation.toFixed(3)),
    sub30HzRumbleRatio: metrics.sub30HzRumbleRatio,
    recommendedPreGainDb,
    issues,
  };
}

/**
 * Comprehensive broadcast-grade audio analysis from raw channel arrays or AudioBuffer.
 */
export function analyzeChannels(channels: Float32Array[], sampleRate: number): AudioAnalysis {
  const numCh = channels.length;
  const length = channels[0]?.length || 0;
  const duration = length / sampleRate;

  const { integratedLufs, shortTermMaxLufs, loudnessRange } = computeITU1770Loudness(channels, sampleRate);
  const { truePeak, samplePeak, clippedSamples } = computeTruePeakLinear(channels);
  const truePeakDb = 20 * Math.log10(Math.max(truePeak, 1e-6));
  const samplePeakDb = 20 * Math.log10(Math.max(samplePeak, 1e-6));

  const chL = channels[0];
  const chR = numCh > 1 ? channels[1] : chL;
  const stride = Math.max(1, Math.floor(length / 250000));

  let sumSqTotal = 0;
  let sumLR = 0;
  let sumLL = 0;
  let sumRR = 0;
  let sumMidSq = 0;
  let sumSideSq = 0;
  let count = 0;

  for (let i = 0; i < length; i += stride) {
    const l = chL[i];
    const r = chR[i];
    sumSqTotal += 0.5 * (l * l + r * r);
    sumLR += l * r;
    sumLL += l * l;
    sumRR += r * r;
    const m = 0.5 * (l + r);
    const s = 0.5 * (l - r);
    sumMidSq += m * m;
    sumSideSq += s * s;
    count++;
  }

  const rms = Math.sqrt(sumSqTotal / Math.max(1, count));
  const rmsL = Math.sqrt(sumLL / Math.max(1, count));
  const rmsR = Math.sqrt(sumRR / Math.max(1, count));
  const lrBalanceDb =
    numCh === 1
      ? 0
      : 20 * Math.log10(Math.max(rmsL, 1e-6)) - 20 * Math.log10(Math.max(rmsR, 1e-6));

  const rmsDb = 20 * Math.log10(Math.max(rms, 1e-6));
  const crestFactorDb = Math.max(0, truePeakDb - rmsDb);
  const dynamicRange = Math.max(0, truePeakDb - integratedLufs);

  const denomCorr = Math.sqrt(sumLL * sumRR);
  const stereoCorrelation = numCh === 1 ? 1.0 : denomCorr > 1e-12 ? sumLR / denomCorr : 1.0;
  const stereoWidthRatio = numCh === 1 ? 0 : Math.sqrt(sumSideSq / Math.max(sumMidSq, 1e-12));

  const winSamples = Math.max(64, Math.floor(sampleRate * 0.05));
  const winRmsList: number[] = [];
  const winStep = Math.max(winSamples, Math.floor(length / 200));
  for (let start = 0; start + winSamples <= length; start += winStep) {
    let sq = 0;
    for (let i = 0; i < winSamples; i++) {
      const s = 0.5 * (chL[start + i] + chR[start + i]);
      sq += s * s;
    }
    const wRms = Math.sqrt(sq / winSamples);
    if (wRms > 1e-6) winRmsList.push(20 * Math.log10(wRms));
  }
  winRmsList.sort((a, b) => a - b);
  const noiseFloorDb =
    winRmsList.length > 0 ? winRmsList[Math.floor(winRmsList.length * 0.05)] : -90;

  const { bands: spectralBalance, sub30HzRumbleRatio } = computeSpectralBalanceWithRumble(
    channels,
    sampleRate
  );

  const mixHealth = diagnoseMixHealth(channels, sampleRate, {
    integratedLufs,
    truePeakDb,
    dynamicRange,
    clippedSamples,
    lrBalanceDb,
    sub30HzRumbleRatio,
  });

  const round2 = (n: number) => parseFloat(n.toFixed(2));

  return {
    integratedLufs: round2(integratedLufs),
    shortTermMaxLufs: round2(shortTermMaxLufs),
    loudnessRange: round2(loudnessRange),
    truePeakDb: round2(truePeakDb),
    samplePeakDb: round2(samplePeakDb),
    dynamicRange: round2(dynamicRange),
    crestFactorDb: round2(crestFactorDb),
    rmsDb: round2(rmsDb),
    stereoCorrelation: parseFloat(stereoCorrelation.toFixed(3)),
    stereoWidthRatio: parseFloat(stereoWidthRatio.toFixed(3)),
    clippedSamples,
    noiseFloorDb: round2(noiseFloorDb),
    spectralBalance,
    mixHealth,
    duration,
    sampleRate,
    channels: numCh,
    loudness: round2(integratedLufs),
    peak: round2(truePeakDb),
  };
}

export function analyzeAudioBuffer(audioBuffer: AudioBuffer): AudioAnalysis {
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    channels.push(audioBuffer.getChannelData(ch));
  }
  return analyzeChannels(channels, audioBuffer.sampleRate);
}
