import { AudioAnalysis, CuratedReferenceId, Genre } from '../types';

export interface CuratedReferenceProfile {
  id: CuratedReferenceId;
  name: string;
  cityTag: string;
  genre: Genre;
  isPro: boolean;
  description: string;
  sonicNotes: string;
  analysis: AudioAnalysis;
}

function makeBenchmarkAnalysis(params: {
  integratedLufs: number;
  dynamicRange: number;
  stereoWidthRatio: number;
  stereoCorrelation: number;
  spectral: {
    sub: number;
    bass: number;
    lowMid: number;
    mid: number;
    upperMid: number;
    presence: number;
    air: number;
  };
}): AudioAnalysis {
  const { integratedLufs, dynamicRange, stereoWidthRatio, stereoCorrelation, spectral } = params;
  const truePeakDb = -1.0;
  return {
    integratedLufs,
    shortTermMaxLufs: integratedLufs + 2.2,
    loudnessRange: Math.max(2.5, dynamicRange * 0.55),
    truePeakDb,
    samplePeakDb: truePeakDb - 0.1,
    dynamicRange,
    crestFactorDb: dynamicRange + 1.8,
    rmsDb: integratedLufs - 0.4,
    stereoCorrelation,
    stereoWidthRatio,
    clippedSamples: 0,
    noiseFloorDb: -76,
    spectralBalance: {
      ...spectral,
      low: spectral.sub + spectral.bass,
      high: spectral.presence + spectral.air,
    },
    mixHealth: {
      score: 98,
      lrBalanceDb: 0,
      subBassCorrelation: 0.98,
      sub30HzRumbleRatio: 0.08,
      recommendedPreGainDb: 0,
      issues: [],
    },
    duration: 180,
    sampleRate: 44100,
    channels: 2,
    loudness: integratedLufs,
    peak: truePeakDb,
  };
}

/**
 * Royalty-free studio-calibrated spectral, loudness (LUFS), dynamics (PLR),
 * and stereo width benchmarks so artists can match commercial sonic targets
 * without uploading a copyrighted reference file.
 */
export const CURATED_REFERENCE_LIBRARY: CuratedReferenceProfile[] = [
  {
    id: 'lagos-club-afrobeats',
    name: 'Lagos Club Afrobeats',
    cityTag: 'Lagos · Free Preview',
    genre: Genre.AFROBEATS,
    isPro: false,
    description: 'Punchy 60–110 Hz groove pocket, sculpted 280 Hz warmth, forward vocal sheen.',
    sonicNotes: '-9.4 LUFS · PLR 7.9 dB · Wide percussion / mono sub',
    analysis: makeBenchmarkAnalysis({
      integratedLufs: -9.4,
      dynamicRange: 7.9,
      stereoWidthRatio: 0.44,
      stereoCorrelation: 0.72,
      spectral: {
        sub: 0.16,
        bass: 0.24,
        lowMid: 0.13,
        mid: 0.15,
        upperMid: 0.13,
        presence: 0.11,
        air: 0.08,
      },
    }),
  },
  {
    id: 'joburg-private-amapiano',
    name: 'Johannesburg Private-School Amapiano',
    cityTag: 'Joburg · PRO',
    genre: Genre.AMAPIANO,
    isPro: true,
    description: 'Deep mono-locked log-drum weight, lush Rhodes chords, airy wide shakers.',
    sonicNotes: '-8.8 LUFS · PLR 7.4 dB · Heavy 40–100 Hz sub + wide highs',
    analysis: makeBenchmarkAnalysis({
      integratedLufs: -8.8,
      dynamicRange: 7.4,
      stereoWidthRatio: 0.52,
      stereoCorrelation: 0.65,
      spectral: {
        sub: 0.21,
        bass: 0.25,
        lowMid: 0.11,
        mid: 0.12,
        upperMid: 0.11,
        presence: 0.11,
        air: 0.09,
      },
    }),
  },
  {
    id: 'uk-afroswing',
    name: 'UK Afroswing',
    cityTag: 'London · PRO',
    genre: Genre.AFRO_FUSION,
    isPro: true,
    description: 'Tight 808 slide control, crisp 2.5–4 kHz UK vocal bite, clean upper-mid glue.',
    sonicNotes: '-10.0 LUFS · PLR 8.2 dB · Tight sub + crisp vocal focus',
    analysis: makeBenchmarkAnalysis({
      integratedLufs: -10.0,
      dynamicRange: 8.2,
      stereoWidthRatio: 0.46,
      stereoCorrelation: 0.71,
      spectral: {
        sub: 0.17,
        bass: 0.21,
        lowMid: 0.12,
        mid: 0.15,
        upperMid: 0.15,
        presence: 0.12,
        air: 0.08,
      },
    }),
  },
  {
    id: 'atlanta-trap',
    name: 'Atlanta Trap',
    cityTag: 'Atlanta · PRO',
    genre: Genre.TRAP,
    isPro: true,
    description: 'Massive sub-60 Hz 808 extension, scooped low-mids, razor-sharp 10 kHz hi-hat sizzle.',
    sonicNotes: '-8.5 LUFS · PLR 7.0 dB · Loud competitive 808 + crispy top',
    analysis: makeBenchmarkAnalysis({
      integratedLufs: -8.5,
      dynamicRange: 7.0,
      stereoWidthRatio: 0.48,
      stereoCorrelation: 0.68,
      spectral: {
        sub: 0.24,
        bass: 0.22,
        lowMid: 0.10,
        mid: 0.12,
        upperMid: 0.11,
        presence: 0.11,
        air: 0.10,
      },
    }),
  },
  {
    id: 'alte-rnb',
    name: 'Alté R&B',
    cityTag: 'Lagos / London · PRO',
    genre: Genre.RB,
    isPro: true,
    description: 'Silky open dynamics, warm low-mid body, spacious stereo pads & intimate vocals.',
    sonicNotes: '-11.6 LUFS · PLR 9.8 dB · High dynamic headroom + wide air',
    analysis: makeBenchmarkAnalysis({
      integratedLufs: -11.6,
      dynamicRange: 9.8,
      stereoWidthRatio: 0.56,
      stereoCorrelation: 0.61,
      spectral: {
        sub: 0.13,
        bass: 0.19,
        lowMid: 0.16,
        mid: 0.17,
        upperMid: 0.14,
        presence: 0.12,
        air: 0.09,
      },
    }),
  },
];

export function getCuratedReferenceById(
  id: CuratedReferenceId | null | undefined
): CuratedReferenceProfile | null {
  if (!id) return null;
  return CURATED_REFERENCE_LIBRARY.find((p) => p.id === id) || null;
}
