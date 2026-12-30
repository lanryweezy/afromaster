import { PlanTier, ProFeatureId } from '../types';

export interface ProFeatureDefinition {
  id: ProFeatureId;
  title: string;
  shortBadge: string;
  summary: string;
  creditCost: number;
  includedTiers: PlanTier[];
  highlights: string[];
}

export const PRO_FEATURES: Record<ProFeatureId, ProFeatureDefinition> = {
  ai_stem_separation: {
    id: 'ai_stem_separation',
    title: 'In-Browser AI 4-Stem Separation',
    shortBadge: 'PRO · 2 CR',
    summary:
      'Split any song into Vocals, Drums, Bass, and Instruments right in your browser without exporting stems from your DAW.',
    creditCost: 2,
    includedTiers: ['pro', 'label'],
    highlights: [
      '2048-pt STFT Harmonic-Percussive + Center-Vocal separation with phase-accurate reconstruction',
      'WebGPU / ONNX HTDemucs runtime acceleration ready',
      'Instant per-stem gain, mute, solo, and role bus processing inside the console',
    ],
  },
  smart_reference_match: {
    id: 'smart_reference_match',
    title: 'Smart Reference Loudness, Dynamics & Width Match',
    shortBadge: 'PRO · 1 CR',
    summary:
      'Extend basic 7-band EQ matching to automatically match your reference track’s integrated LUFS, dynamic range (PLR), and stereo width profile.',
    creditCost: 1,
    includedTiers: ['pro', 'label'],
    highlights: [
      'Automatic integrated LUFS adoption from any commercial or curated reference',
      'Adaptive PLR / dynamic density calibration across LR4 multiband compressors',
      'Phase-safe stereo width convergence with bass-mono protection',
    ],
  },
  curated_reference_library: {
    id: 'curated_reference_library',
    title: 'Curated Genre Reference Library',
    shortBadge: 'PRO · 1 CR',
    summary:
      'Unlock all 5 studio-calibrated royalty-free commercial benchmarks (Johannesburg Amapiano, UK Afroswing, Atlanta Trap, Alté R&B, plus Lagos Club Afrobeats).',
    creditCost: 1,
    includedTiers: ['pro', 'label'],
    highlights: [
      'Calibrated 7-band FFT spectral curves + target LUFS, PLR, and stereo width',
      'No reference file needed, ready out of the box',
      'One-click switching across Afrobeats, Amapiano, Afroswing, Trap & Alté R&B',
    ],
  },
  stem_bus_processing: {
    id: 'stem_bus_processing',
    title: 'Stem-Specific Bus Processing DSP',
    shortBadge: 'PRO · 1 CR',
    summary:
      'Apply dedicated mastering bus chains per stem role before summing: Vocal De-Esser & Presence, Drum Transient Glue, Mono-Locked Log-Drum/808 Sub Comp, and Wide Instrument Shimmer.',
    creditCost: 1,
    includedTiers: ['pro', 'label'],
    highlights: [
      'Vocals: 95 Hz HPF, dynamic 6.5 kHz de-esser, 3.2 kHz presence + optical leveling',
      'Drums: Transient snap shaper + VCA bus glue + 320 Hz boxiness cleanup',
      'Bass: 48 dB/oct <150 Hz mono lock + 4:1 sub compression + phone-speaker harmonics',
      'Instruments: Center vocal-pocket dip + wide 9 kHz Side shimmer',
    ],
  },
  album_sequencer: {
    id: 'album_sequencer',
    title: 'Multi-Track Album Sequencer & Crossfade Editor',
    shortBadge: 'EP/PRO · 2 CR',
    summary:
      'Reorder album/EP tracks, set exact inter-track silence gaps or equal-power crossfades, audition track transitions, and export a continuous sequenced master + CUE sheet.',
    creditCost: 2,
    includedTiers: ['ep', 'pro', 'label'],
    highlights: [
      'Exact inter-track silence gaps (0.0s–5.0s) or equal-power cosine crossfades (0.5s–6.0s)',
      'Track 1 → Track N loudness & True-Peak continuity flow meter',
      'Audition live track-to-track transitions and export continuous sequenced WAV + .CUE',
    ],
  },
};

const TIER_RANK: Record<PlanTier, number> = {
  free: 0,
  ep: 1,
  pro: 2,
  label: 3,
};

export function promotePlanTier(current: PlanTier, incoming: PlanTier): PlanTier {
  return TIER_RANK[incoming] > TIER_RANK[current] ? incoming : current;
}

export function getTierDisplayLabel(tier: PlanTier, billing?: 'monthly' | 'pack'): string {
  switch (tier) {
    case 'label':
      return billing === 'monthly' ? 'LABEL PRO · MONTHLY' : 'LABEL DESK';
    case 'pro':
      return billing === 'monthly' ? 'PRO PRODUCER · MONTHLY' : 'PRO STUDIO';
    case 'ep':
      return 'EP PACK';
    default:
      return 'FREE TIER';
  }
}

export function hasFeatureAccess(
  featureId: ProFeatureId,
  userTier: PlanTier,
  unlockedFeatureIds: ProFeatureId[]
): boolean {
  const def = PRO_FEATURES[featureId];
  if (!def) return true;
  if (def.includedTiers.includes(userTier)) return true;
  return unlockedFeatureIds.includes(featureId);
}
