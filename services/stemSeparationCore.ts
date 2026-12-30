import { fftRadix2 } from './audioAnalysisService';

export type StemSeparationProgressCallback = (stage: string, progress: number) => void;

export interface SeparatedStemChannels {
  vocals: [Float32Array, Float32Array];
  drums: [Float32Array, Float32Array];
  bass: [Float32Array, Float32Array];
  instruments: [Float32Array, Float32Array];
}

function medianOf5(a: number, b: number, c: number, d: number, e: number): number {
  const arr = [a, b, c, d, e];
  arr.sort((x, y) => x - y);
  return arr[2];
}

function medianOf7(
  a: number,
  b: number,
  c: number,
  d: number,
  e: number,
  f: number,
  g: number
): number {
  const arr = [a, b, c, d, e, f, g];
  arr.sort((x, y) => x - y);
  return arr[3];
}

function smoothStep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Pure Worker-safe 4-Stem Spectral-Spatial Separator (STFT + HPSS + Center-Vocal Wiener Masking).
 *
 * Uses 2048-pt Square-Root Hann STFT (50% overlap) with exact COLA reconstruction:
 * the 4 soft Wiener masks (vocals + drums + bass + instruments) sum to 1.0 at every
 * time-frequency bin, ensuring zero phase artifacts and exact unity reconstruction
 * when summed back at 0 dB gain.
 */
export function separateStereoToFourStemsSync(
  inputL: Float32Array,
  inputR: Float32Array,
  sampleRate: number,
  onProgress?: StemSeparationProgressCallback
): SeparatedStemChannels {
  const len = inputL.length;
  const N = 2048;
  const hop = N >> 1; // 1024 samples (50% overlap)
  const bins = (N >> 1) + 1; // 1025 unique bins (DC..Nyquist)

  // Pad with hop samples on both ends so edge frames reconstruct with exact COLA = 1.0
  const pad = hop;
  const paddedLen = len + pad * 2;
  const numFrames = Math.ceil((paddedLen - N) / hop) + 1;

  onProgress?.('Computing 2048-pt STFT stereo spectrogram', 8);

  // Square-root Hann window: sin(pi * n / N) => w^2(n) + w^2(n + N/2) === 1.0
  const win = new Float32Array(N);
  for (let n = 0; n < N; n++) {
    win[n] = Math.sin((Math.PI * n) / N);
  }

  // Precompute frequency priors per bin
  const bassPrior = new Float32Array(bins);
  const vocalPrior = new Float32Array(bins);
  const drumPrior = new Float32Array(bins);

  for (let k = 0; k < bins; k++) {
    const f = (k * sampleRate) / N;
    // Bass: strong below 175 Hz, smooth rolloff by 280 Hz
    bassPrior[k] = 1.0 - smoothStep(155, 280, f);
    // Vocals: formant & presence region 175 Hz - 7200 Hz
    vocalPrior[k] = smoothStep(140, 260, f) * (1.0 - smoothStep(5200, 9200, f));
    // Drums: kick (45-140 Hz), snare body (180-550 Hz), hi-hat/shaker (3.5-18 kHz)
    const kickW = smoothStep(35, 60, f) * (1.0 - smoothStep(120, 200, f));
    const snareW = smoothStep(150, 220, f) * (1.0 - smoothStep(480, 900, f));
    const hatW = smoothStep(3200, 5200, f);
    drumPrior[k] = Math.min(1.0, 0.35 + 0.65 * Math.max(kickW, snareW, hatW));
  }

  // Forward STFT: store complex spectra (L & R) and combined magnitude + Mid/Side ratio
  const specLr = new Float32Array(numFrames * bins);
  const specLi = new Float32Array(numFrames * bins);
  const specRr = new Float32Array(numFrames * bins);
  const specRi = new Float32Array(numFrames * bins);
  const magMix = new Float32Array(numFrames * bins);
  const centerRatio = new Float32Array(numFrames * bins);

  const reL = new Float32Array(N);
  const imL = new Float32Array(N);
  const reR = new Float32Array(N);
  const imR = new Float32Array(N);

  for (let frame = 0; frame < numFrames; frame++) {
    const start = frame * hop - pad;
    reL.fill(0);
    imL.fill(0);
    reR.fill(0);
    imR.fill(0);

    for (let n = 0; n < N; n++) {
      const idx = start + n;
      if (idx >= 0 && idx < len) {
        const w = win[n];
        reL[n] = inputL[idx] * w;
        reR[n] = inputR[idx] * w;
      }
    }

    fftRadix2(reL, imL, false);
    fftRadix2(reR, imR, false);

    const rowOffset = frame * bins;
    for (let k = 0; k < bins; k++) {
      const lr = reL[k];
      const li = imL[k];
      const rr = reR[k];
      const ri = imR[k];
      specLr[rowOffset + k] = lr;
      specLi[rowOffset + k] = li;
      specRr[rowOffset + k] = rr;
      specRi[rowOffset + k] = ri;

      const midR = 0.5 * (lr + rr);
      const midI = 0.5 * (li + ri);
      const sideR = 0.5 * (lr - rr);
      const sideI = 0.5 * (li - ri);
      const midE = midR * midR + midI * midI;
      const sideE = sideR * sideR + sideI * sideI;

      magMix[rowOffset + k] = Math.sqrt(midE + sideE);
      centerRatio[rowOffset + k] = midE / (midE + sideE + 1e-12);
    }

    if (frame % 40 === 0) {
      onProgress?.('Computing 2048-pt STFT stereo spectrogram', 8 + Math.round((frame / numFrames) * 28));
    }
  }

  // Pass 2: Harmonic-Percussive Separation (HPSS) + 4-Stem Wiener Masking + Inverse STFT
  onProgress?.('Running HPSS drum & center-vocal Wiener masking', 38);

  const outVL = new Float32Array(paddedLen);
  const outVR = new Float32Array(paddedLen);
  const outDL = new Float32Array(paddedLen);
  const outDR = new Float32Array(paddedLen);
  const outBL = new Float32Array(paddedLen);
  const outBR = new Float32Array(paddedLen);
  const outIL = new Float32Array(paddedLen);
  const outIR = new Float32Array(paddedLen);

  const invRe = new Float32Array(N);
  const invIm = new Float32Array(N);

  const mVoc = new Float32Array(bins);
  const mDrm = new Float32Array(bins);
  const mBas = new Float32Array(bins);
  const mIns = new Float32Array(bins);

  const synthAndAdd = (
    srcR: Float32Array,
    srcI: Float32Array,
    rowOffset: number,
    mask: Float32Array,
    dest: Float32Array,
    outStart: number
  ) => {
    // Hermitian-symmetric fill for real IFFT
    invRe[0] = srcR[rowOffset] * mask[0];
    invIm[0] = 0;
    const half = N >> 1;
    invRe[half] = srcR[rowOffset + half] * mask[half];
    invIm[half] = 0;

    for (let k = 1; k < half; k++) {
      const m = mask[k];
      const r = srcR[rowOffset + k] * m;
      const im = srcI[rowOffset + k] * m;
      invRe[k] = r;
      invIm[k] = im;
      invRe[N - k] = r;
      invIm[N - k] = -im;
    }

    fftRadix2(invRe, invIm, true);

    for (let n = 0; n < N; n++) {
      const idx = outStart + n;
      if (idx >= 0 && idx < paddedLen) {
        dest[idx] += invRe[n] * win[n];
      }
    }
  };

  for (let frame = 0; frame < numFrames; frame++) {
    const rowOffset = frame * bins;
    const fM2 = Math.max(0, frame - 2) * bins;
    const fM1 = Math.max(0, frame - 1) * bins;
    const fP1 = Math.min(numFrames - 1, frame + 1) * bins;
    const fP2 = Math.min(numFrames - 1, frame + 2) * bins;

    for (let k = 0; k < bins; k++) {
      // Temporal median (5 frames) -> Harmonic envelope
      const harm = medianOf5(
        magMix[fM2 + k],
        magMix[fM1 + k],
        magMix[rowOffset + k],
        magMix[fP1 + k],
        magMix[fP2 + k]
      );

      // Frequency median (7 bins) -> Percussive transient envelope
      const kM3 = Math.max(0, k - 3);
      const kM2 = Math.max(0, k - 2);
      const kM1 = Math.max(0, k - 1);
      const kP1 = Math.min(bins - 1, k + 1);
      const kP2 = Math.min(bins - 1, k + 2);
      const kP3 = Math.min(bins - 1, k + 3);
      const perc = medianOf7(
        magMix[rowOffset + kM3],
        magMix[rowOffset + kM2],
        magMix[rowOffset + kM1],
        magMix[rowOffset + k],
        magMix[rowOffset + kP1],
        magMix[rowOffset + kP2],
        magMix[rowOffset + kP3]
      );

      const h2 = harm * harm;
      const p2 = perc * perc;
      const hpDen = h2 + p2 + 1e-12;
      const harmProb = h2 / hpDen;
      const percProb = p2 / hpDen;
      const ctr = centerRatio[rowOffset + k];

      // 4-stem unnormalized likelihoods
      const wBass = bassPrior[k] * (0.25 + 0.75 * harmProb) * (0.35 + 0.65 * ctr);
      const wDrums = percProb * drumPrior[k] * (1.0 - 0.45 * bassPrior[k] * harmProb);
      const wVocals =
        vocalPrior[k] *
        harmProb *
        Math.pow(Math.max(0, (ctr - 0.35) / 0.65), 1.4) *
        (1.0 - bassPrior[k]);
      const wInst = Math.max(
        0.04,
        (1.0 - bassPrior[k]) * (harmProb * (1.0 - 0.72 * Math.max(0, ctr - 0.35)) + 0.15)
      );

      // Exact Wiener normalization: mVoc + mDrm + mBas + mIns === 1.0
      const sum = wBass + wDrums + wVocals + wInst + 1e-12;
      mBas[k] = wBass / sum;
      mDrm[k] = wDrums / sum;
      mVoc[k] = wVocals / sum;
      mIns[k] = wInst / sum;
    }

    const outStart = frame * hop;
    synthAndAdd(specLr, specLi, rowOffset, mVoc, outVL, outStart);
    synthAndAdd(specRr, specRi, rowOffset, mVoc, outVR, outStart);
    synthAndAdd(specLr, specLi, rowOffset, mDrm, outDL, outStart);
    synthAndAdd(specRr, specRi, rowOffset, mDrm, outDR, outStart);
    synthAndAdd(specLr, specLi, rowOffset, mBas, outBL, outStart);
    synthAndAdd(specRr, specRi, rowOffset, mBas, outBR, outStart);
    synthAndAdd(specLr, specLi, rowOffset, mIns, outIL, outStart);
    synthAndAdd(specRr, specRi, rowOffset, mIns, outIR, outStart);

    if (frame % 30 === 0) {
      onProgress?.(
        'Reconstructing 4 isolated stereo stems (Vocals, Drums, Bass, Instruments)',
        40 + Math.round((frame / numFrames) * 56)
      );
    }
  }

  onProgress?.('4-Stem separation complete', 100);

  return {
    vocals: [outVL.slice(pad, pad + len), outVR.slice(pad, pad + len)],
    drums: [outDL.slice(pad, pad + len), outDR.slice(pad, pad + len)],
    bass: [outBL.slice(pad, pad + len), outBR.slice(pad, pad + len)],
    instruments: [outIL.slice(pad, pad + len), outIR.slice(pad, pad + len)],
  };
}
