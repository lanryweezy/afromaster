import { fftRadix2 } from './audioAnalysisService';

export interface KeyCandidate {
  key: string;        // e.g. "F# Minor"
  tonic: string;      // e.g. "F#"
  mode: 'Major' | 'Minor';
  camelot: string;    // e.g. "11A"
  confidence: number; // 0 - 100
}

export interface BpmKeyResult {
  bpm: number;
  bpmConfidence: number; // 0 - 100
  halfTimeBpm: number;
  doubleTimeBpm: number;
  key: string;           // e.g. "F# Minor"
  tonic: string;
  mode: 'Major' | 'Minor';
  camelot: string;
  relativeKey: string;
  keyConfidence: number; // 0 - 100
  topKeys: KeyCandidate[];
  chromaProfile: number[]; // 12 pitch classes C..B normalized 0..1
  duration: number;
}

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

// Camelot wheel codes indexed by pitch class (0=C .. 11=B)
const CAMELOT_MAJOR = ['8B', '3B', '10B', '5B', '12B', '7B', '2B', '9B', '4B', '11B', '6B', '1B'];
const CAMELOT_MINOR = ['5A', '12A', '7A', '2A', '9A', '4A', '11A', '6A', '1A', '8A', '3A', '10A'];

// Krumhansl-Schmuckler tonal key profiles (C..B)
const KS_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KS_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function pearsonCorrelation(a: number[], b: number[]): number {
  const n = a.length;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < n; i++) {
    sumA += a[i];
    sumB += b[i];
  }
  const meanA = sumA / n;
  const meanB = sumB / n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const denom = Math.sqrt(denA * denB);
  return denom > 1e-12 ? num / denom : 0;
}

/**
 * Estimates song BPM using multi-band percussive onset flux + comb-weighted autocorrelation.
 * Tuned for Afrobeats (95-125), Amapiano (110-118), Hip Hop/Trap (70-150), and Pop/House (90-140).
 */
export function detectBpmFromMono(mono: Float32Array, sampleRate: number): {
  bpm: number;
  confidence: number;
  halfTimeBpm: number;
  doubleTimeBpm: number;
} {
  const len = mono.length;
  if (len < sampleRate * 1.5) {
    return { bpm: 112, confidence: 20, halfTimeBpm: 56, doubleTimeBpm: 224 };
  }

  // Analyze up to 60 seconds from the middle of the song (avoids silent intros/outros)
  const maxSamples = Math.min(len, Math.floor(sampleRate * 60));
  const startOffset = Math.max(0, Math.floor((len - maxSamples) / 2));

  // Build ~100 Hz onset strength envelope (10 ms hop) using low-mid + percussive transient energy
  const hop = Math.max(64, Math.round(sampleRate * 0.01));
  const envRate = sampleRate / hop;
  const numFrames = Math.floor(maxSamples / hop);
  if (numFrames < 120) {
    return { bpm: 112, confidence: 25, halfTimeBpm: 56, doubleTimeBpm: 224 };
  }

  const lowEnergy = new Float32Array(numFrames);
  const fullEnergy = new Float32Array(numFrames);
  const lpAlpha = 1 - Math.exp((-2 * Math.PI * 220) / sampleRate);
  let lpState = 0;

  for (let f = 0; f < numFrames; f++) {
    const base = startOffset + f * hop;
    let sumLow = 0;
    let sumFull = 0;
    for (let i = 0; i < hop; i++) {
      const s = mono[base + i];
      lpState += lpAlpha * (s - lpState);
      sumLow += lpState * lpState;
      sumFull += s * s;
    }
    lowEnergy[f] = Math.sqrt(sumLow / hop);
    fullEnergy[f] = Math.sqrt(sumFull / hop);
  }

  // Half-wave rectified positive onset flux (captures kick & snare attacks cleanly)
  const onset = new Float32Array(numFrames);
  let onsetMean = 0;
  for (let f = 1; f < numFrames; f++) {
    const dLow = Math.max(0, lowEnergy[f] - lowEnergy[f - 1]);
    const dFull = Math.max(0, fullEnergy[f] - fullEnergy[f - 1]);
    const v = dLow * 0.65 + dFull * 0.35;
    onset[f] = v;
    onsetMean += v;
  }
  onsetMean /= numFrames;

  // Zero-mean onset envelope for clean autocorrelation
  let energyTotal = 0;
  for (let f = 0; f < numFrames; f++) {
    onset[f] -= onsetMean;
    energyTotal += onset[f] * onset[f];
  }
  if (energyTotal < 1e-10) {
    return { bpm: 112, confidence: 15, halfTimeBpm: 56, doubleTimeBpm: 224 };
  }

  const minBpm = 68;
  const maxBpm = 172;
  const minLag = Math.max(10, Math.floor((60 * envRate) / maxBpm));
  const maxLag = Math.min(Math.floor(numFrames * 0.45), Math.ceil((60 * envRate) / minBpm));

  const corr = new Float32Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    const count = numFrames - lag;
    for (let f = 0; f < count; f++) {
      sum += onset[f] * onset[f + lag];
    }
    corr[lag] = sum / Math.max(1, count);
  }

  // Combine fundamental lag with 2-beat and 4-beat rhythmic reinforcement + mild musical prior near 112 BPM
  let bestLag = minLag;
  let bestScore = -Infinity;
  let secondScore = -Infinity;

  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * envRate) / lag;
    const c1 = corr[lag];
    const lag2 = lag * 2;
    let c2 = 0;
    if (lag2 < numFrames * 0.6) {
      let s2 = 0;
      const cnt2 = numFrames - lag2;
      for (let f = 0; f < cnt2; f++) s2 += onset[f] * onset[f + lag2];
      c2 = s2 / Math.max(1, cnt2);
    }
    // Gentle Gaussian tempo prior centered around 114 BPM (avoids accidental half/double octave jumps)
    const octDist = Math.log2(bpm / 114);
    const prior = Math.exp(-0.5 * (octDist / 0.72) * (octDist / 0.72));
    const score = (c1 + 0.45 * Math.max(0, c2)) * (0.72 + 0.28 * prior);

    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      bestLag = lag;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }

  // Parabolic interpolation around bestLag for sub-frame precision
  let refinedLag = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const y0 = corr[bestLag - 1];
    const y1 = corr[bestLag];
    const y2 = corr[bestLag + 1];
    const denom = 2 * (y0 - 2 * y1 + y2);
    if (Math.abs(denom) > 1e-12) {
      const delta = Math.max(-0.5, Math.min(0.5, (y0 - y2) / denom));
      refinedLag = bestLag + delta;
    }
  }

  const rawBpm = (60 * envRate) / refinedLag;
  const bpm = Math.round(rawBpm);
  const normPeak = Math.max(0, corr[bestLag] / (energyTotal / numFrames));
  const confidence = Math.round(Math.max(35, Math.min(99, normPeak * 145 + 22)));

  return {
    bpm,
    confidence,
    halfTimeBpm: Math.round(bpm / 2),
    doubleTimeBpm: Math.round(bpm * 2),
  };
}

/**
 * Estimates musical key & scale using an 8192-pt FFT chromagram + Krumhansl-Schmuckler profiles.
 */
export function detectKeyFromMono(mono: Float32Array, sampleRate: number): {
  key: string;
  tonic: string;
  mode: 'Major' | 'Minor';
  camelot: string;
  relativeKey: string;
  confidence: number;
  topKeys: KeyCandidate[];
  chromaProfile: number[];
} {
  const fftSize = 8192;
  const half = fftSize >> 1;
  const len = mono.length;

  const hann = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }

  const chroma = new Float64Array(12);
  const real = new Float32Array(fftSize);
  const imag = new Float32Array(fftSize);

  const numFrames = len <= fftSize ? 1 : Math.min(28, Math.max(8, Math.floor(len / fftSize)));
  const hzPerBin = sampleRate / fftSize;
  const minBin = Math.max(2, Math.floor(55 / hzPerBin));
  const maxBin = Math.min(half - 1, Math.ceil(3520 / hzPerBin));

  for (let f = 0; f < numFrames; f++) {
    const start = numFrames === 1 ? 0 : Math.floor(((len - fftSize) * f) / (numFrames - 1));
    real.fill(0);
    imag.fill(0);
    for (let i = 0; i < fftSize && start + i < len; i++) {
      real[i] = mono[start + i] * hann[i];
    }
    fftRadix2(real, imag);

    for (let b = minBin; b <= maxBin; b++) {
      const mag = Math.sqrt(real[b] * real[b] + imag[b] * imag[b]);
      if (mag < 1e-6) continue;
      const freq = b * hzPerBin;
      const midi = 69 + 12 * Math.log2(freq / 440);
      const nearest = Math.round(midi);
      const dist = Math.abs(midi - nearest);
      // Ignore noisy off-pitch energy between semitones
      if (dist > 0.38) continue;
      const pitchClass = ((nearest % 12) + 12) % 12;
      const weight = (1 - dist * 1.4) * (freq < 900 ? 1.15 : 0.85);
      chroma[pitchClass] += mag * mag * weight;
    }
  }

  const maxChroma = Math.max(1e-12, ...Array.from(chroma));
  const chromaNorm = Array.from(chroma, (v) => parseFloat((v / maxChroma).toFixed(4)));

  const scored: Array<KeyCandidate & { rawScore: number }> = [];
  for (let root = 0; root < 12; root++) {
    const rotated = new Array<number>(12);
    for (let i = 0; i < 12; i++) rotated[i] = chromaNorm[(root + i) % 12];

    const majCorr = pearsonCorrelation(rotated, KS_MAJOR);
    const minCorr = pearsonCorrelation(rotated, KS_MINOR);

    scored.push({
      key: `${NOTE_NAMES[root]} Major`,
      tonic: NOTE_NAMES[root],
      mode: 'Major',
      camelot: CAMELOT_MAJOR[root],
      confidence: Math.round(Math.max(0, Math.min(99, (majCorr + 0.15) * 85))),
      rawScore: majCorr,
    });
    scored.push({
      key: `${NOTE_NAMES[root]} Minor`,
      tonic: NOTE_NAMES[root],
      mode: 'Minor',
      camelot: CAMELOT_MINOR[root],
      confidence: Math.round(Math.max(0, Math.min(99, (minCorr + 0.15) * 85))),
      rawScore: minCorr,
    });
  }

  scored.sort((a, b) => b.rawScore - a.rawScore);
  const best = scored[0];
  const rootIdx = NOTE_NAMES.indexOf(best.tonic);
  const relativeKey =
    best.mode === 'Major'
      ? `${NOTE_NAMES[(rootIdx + 9) % 12]} Minor`
      : `${NOTE_NAMES[(rootIdx + 3) % 12]} Major`;

  return {
    key: best.key,
    tonic: best.tonic,
    mode: best.mode,
    camelot: best.camelot,
    relativeKey,
    confidence: best.confidence,
    topKeys: scored.slice(0, 3).map(({ rawScore: _r, ...item }) => item),
    chromaProfile: chromaNorm,
  };
}

/**
 * Full browser-side BPM & Musical Key detection on an AudioBuffer (0 server cost).
 */
export function analyzeBpmAndKey(buffer: AudioBuffer): BpmKeyResult {
  const len = buffer.length;
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;

  const mono = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    mono[i] = 0.5 * (ch0[i] + ch1[i]);
  }

  const bpmInfo = detectBpmFromMono(mono, buffer.sampleRate);
  const keyInfo = detectKeyFromMono(mono, buffer.sampleRate);

  return {
    bpm: bpmInfo.bpm,
    bpmConfidence: bpmInfo.confidence,
    halfTimeBpm: bpmInfo.halfTimeBpm,
    doubleTimeBpm: bpmInfo.doubleTimeBpm,
    key: keyInfo.key,
    tonic: keyInfo.tonic,
    mode: keyInfo.mode,
    camelot: keyInfo.camelot,
    relativeKey: keyInfo.relativeKey,
    keyConfidence: keyInfo.confidence,
    topKeys: keyInfo.topKeys,
    chromaProfile: keyInfo.chromaProfile,
    duration: buffer.duration,
  };
}
