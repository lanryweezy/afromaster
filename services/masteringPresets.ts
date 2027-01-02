import {
  AudioAnalysis,
  Genre,
  LoudnessTarget,
  MasteringSettings,
  MasteringVariation,
  StereoWidth,
  TonePreference,
} from '../types';
import { parseTargetLufs } from '../constants';

export function createBaseMasteringSettings(genre: Genre = Genre.AFROBEATS): MasteringSettings {
  const base: MasteringSettings = {
    genre,
    loudnessTarget: LoudnessTarget.STREAMING_STANDARD,
    tonePreference: TonePreference.BALANCED,
    stereoWidth: StereoWidth.STANDARD,
    customLoudnessValue: -14,
    referenceTrackFile: null,
    referenceTrackBuffer: null,
    referenceTrackAnalysis: null,
    curatedReferenceId: null,
    referenceMatch: {
      matchEq: true,
      matchLoudness: false,
      matchDynamics: false,
      matchStereoWidth: false,
      matchStrength: 75,
    },

    preGain: 1.0,
    finalGain: 1.0,
    autoGainStaging: true,
    lrBalanceTrimDb: 0,
    subsonicFilterHz: 26,
    bassMonoFreqHz: 115,
    stereoWidthAmount: 108,

    eqPhaseMode: 'minimum',
    eq: {
      bassFreq: 95,
      bassGain: 0.8,
      lowMidGain: -0.6,
      midGain: 0.2,
      presenceGain: 0.6,
      trebleFreq: 9500,
      trebleGain: 0.8,
    },

    midSideEq: {
      midBassGain: 0.4,
      midPresenceGain: 0.3,
      sideMudCut: -0.6,
      sideAirGain: 0.8,
    },

    dynamicEq: {
      deEsserAmount: 25,
      boxinessCutAmount: 20,
    },

    transientShaper: {
      lowAttack: 12,
      lowSustain: 0,
      midAttack: 8,
      midSustain: 0,
    },

    exciter: {
      subWarmth: 16,
      airSheen: 14,
    },

    vinylMode: {
      enabled: false,
      ellipticalMonoHz: 150,
      hfDeEssAmount: 45,
    },

    saturation: {
      amount: 14,
      flavor: 'tape',
    },

    crossover: {
      lowMidHz: 160,
      midHighHz: 3200,
    },

    bands: {
      low: { threshold: -22, knee: 8, ratio: 2.8, attack: 0.025, release: 0.18, makeupGain: 0.8 },
      mid: { threshold: -20, knee: 8, ratio: 2.2, attack: 0.015, release: 0.16, makeupGain: 0.5 },
      high: { threshold: -22, knee: 6, ratio: 2.0, attack: 0.008, release: 0.11, makeupGain: 0.5 },
    },

    limiter: {
      threshold: -1.0,
      attack: 0.005,
      release: 0.085,
    },

    restoration: {
      deNoise: 0,
      deClip: 0,
      deReverb: 0,
    },

    preMasterNoiseCleanup: {
      enabled: false,
      autoDetected: false,
      mode: 'full-mix',
      strength: 52,
      humFrequency: '50hz',
      rumbleFilter: true,
    },

    masteringTier: 'standard',
    stemAwareOptions: {
      vocalLiftDb: 2.0,
      logDrumTighten: 76,
      enginePreference: 'auto',
    },

    compressionAmount: 45,
    saturationAmount: 14,
    bassBoost: 0.8,
    trebleBoost: 0.8,
  };

  return applyGenreProfile(base, genre);
}

/**
 * One-click Auto-Fix: calibrates DSP settings from the track's MixHealthReport.
 */
export function applyMixHealthAutoFix(
  settings: MasteringSettings,
  analysis: AudioAnalysis
): MasteringSettings {
  const h = analysis.mixHealth;
  const next: MasteringSettings = {
    ...settings,
    eq: { ...settings.eq },
    midSideEq: { ...settings.midSideEq },
    dynamicEq: { ...settings.dynamicEq },
    transientShaper: { ...settings.transientShaper },
    exciter: { ...settings.exciter },
    vinylMode: { ...settings.vinylMode },
    saturation: { ...settings.saturation },
    crossover: { ...settings.crossover },
    bands: {
      low: { ...settings.bands.low },
      mid: { ...settings.bands.mid },
      high: { ...settings.bands.high },
    },
    limiter: { ...settings.limiter },
    restoration: { ...settings.restoration },
    preMasterNoiseCleanup: settings.preMasterNoiseCleanup
      ? { ...settings.preMasterNoiseCleanup }
      : {
          enabled: false,
          autoDetected: false,
          mode: 'full-mix',
          strength: 52,
          humFrequency: '50hz',
          rumbleFilter: true,
        },
    stemAwareOptions: settings.stemAwareOptions
      ? { ...settings.stemAwareOptions }
      : { vocalLiftDb: 2.0, logDrumTighten: 76, enginePreference: 'auto' },
    autoGainStaging: true,
  };

  // Auto-detect bedroom hiss, AC hum, or generator noise before loudness boosting amplifies it
  if (analysis.noiseFloorDb > -52 && !settings.preMasterNoiseCleanup?.enabled) {
    const isNarrowVocal = analysis.channels === 1 || analysis.stereoWidthRatio < 0.08;
    next.preMasterNoiseCleanup = {
      enabled: true,
      autoDetected: true,
      mode: isNarrowVocal ? 'vocal' : 'full-mix',
      strength: analysis.noiseFloorDb > -44 ? 68 : 48,
      humFrequency: '50hz',
      rumbleFilter: true,
    };
  }

  // Center L/R balance drift
  if (Math.abs(h.lrBalanceDb) >= 0.6) {
    next.lrBalanceTrimDb = Math.max(-3, Math.min(3, parseFloat(h.lrBalanceDb.toFixed(1))));
  }

  // Lock wide/out-of-phase sub bass to mono
  if (h.subBassCorrelation < 0.65) {
    next.bassMonoFreqHz = Math.max(next.bassMonoFreqHz, 135);
    next.midSideEq.sideMudCut = Math.min(next.midSideEq.sideMudCut, -1.5);
  }

  // Remove excessive sub-30Hz rumble
  if (h.sub30HzRumbleRatio > 0.32) {
    next.subsonicFilterHz = Math.max(next.subsonicFilterHz, 32);
  }

  // Repair digital clipping
  if (analysis.clippedSamples > 25 || analysis.truePeakDb > -0.2) {
    next.restoration.deClip = Math.max(
      next.restoration.deClip,
      Math.min(70, Math.round(30 + Math.log10(Math.max(10, analysis.clippedSamples)) * 12))
    );
  }

  // Ease dynamics & restore snap on over-compressed mixes
  if (analysis.dynamicRange < 6.5 && analysis.integratedLufs > -10) {
    next.bands.low.ratio = Math.min(next.bands.low.ratio, 1.8);
    next.bands.mid.ratio = Math.min(next.bands.mid.ratio, 1.6);
    next.bands.high.ratio = Math.min(next.bands.high.ratio, 1.6);
    next.transientShaper.lowAttack = Math.max(next.transientShaper.lowAttack, 22);
    next.transientShaper.midAttack = Math.max(next.transientShaper.midAttack, 16);
  }

  return next;
}

export function applyGenreProfile(settings: MasteringSettings, genre: Genre): MasteringSettings {
  const next: MasteringSettings = {
    ...settings,
    genre,
    eq: { ...settings.eq },
    midSideEq: { ...settings.midSideEq },
    dynamicEq: { ...settings.dynamicEq },
    transientShaper: { ...settings.transientShaper },
    exciter: { ...settings.exciter },
    vinylMode: { ...settings.vinylMode },
    saturation: { ...settings.saturation },
    crossover: { ...settings.crossover },
    bands: {
      low: { ...settings.bands.low },
      mid: { ...settings.bands.mid },
      high: { ...settings.bands.high },
    },
    limiter: { ...settings.limiter },
    restoration: { ...settings.restoration },
  };

  switch (genre) {
    case Genre.AFROBEATS:
      next.loudnessTarget = LoudnessTarget.STREAMING_LOUD;
      next.customLoudnessValue = -11;
      next.tonePreference = TonePreference.WARM;
      next.stereoWidth = StereoWidth.WIDE;
      next.eqPhaseMode = 'minimum';
      next.subsonicFilterHz = 28;
      next.bassMonoFreqHz = 120;
      next.stereoWidthAmount = 114;
      next.eq = {
        bassFreq: 88,
        bassGain: 1.5,
        lowMidGain: -1.0,
        midGain: 0.4,
        presenceGain: 1.0,
        trebleFreq: 10000,
        trebleGain: 1.1,
      };
      next.midSideEq = { midBassGain: 0.8, midPresenceGain: 0.5, sideMudCut: -1.0, sideAirGain: 1.3 };
      next.dynamicEq = { deEsserAmount: 30, boxinessCutAmount: 28 };
      next.transientShaper = { lowAttack: 20, lowSustain: -6, midAttack: 14, midSustain: 0 };
      next.exciter = { subWarmth: 24, airSheen: 20 };
      next.saturation = { amount: 22, flavor: 'tape' };
      next.bands.low = { threshold: -20, knee: 8, ratio: 3.2, attack: 0.022, release: 0.16, makeupGain: 1.2 };
      next.bands.mid = { threshold: -19, knee: 8, ratio: 2.4, attack: 0.014, release: 0.14, makeupGain: 0.8 };
      next.bands.high = { threshold: -21, knee: 6, ratio: 2.2, attack: 0.007, release: 0.1, makeupGain: 0.6 };
      next.limiter.threshold = -1.0;
      break;

    case Genre.AMAPIANO:
      next.loudnessTarget = LoudnessTarget.CLUB;
      next.customLoudnessValue = -9;
      next.tonePreference = TonePreference.WARM;
      next.stereoWidth = StereoWidth.WIDE;
      next.eqPhaseMode = 'minimum';
      next.subsonicFilterHz = 24;
      next.bassMonoFreqHz = 130;
      next.stereoWidthAmount = 118;
      next.eq = {
        bassFreq: 75,
        bassGain: 2.1,
        lowMidGain: -1.2,
        midGain: 0.2,
        presenceGain: 0.9,
        trebleFreq: 10500,
        trebleGain: 1.4,
      };
      next.midSideEq = { midBassGain: 1.2, midPresenceGain: 0.3, sideMudCut: -1.2, sideAirGain: 1.6 };
      next.dynamicEq = { deEsserAmount: 25, boxinessCutAmount: 35 };
      next.transientShaper = { lowAttack: 28, lowSustain: 8, midAttack: 12, midSustain: 0 };
      next.exciter = { subWarmth: 32, airSheen: 22 };
      next.saturation = { amount: 26, flavor: 'tube' };
      next.bands.low = { threshold: -18, knee: 6, ratio: 3.8, attack: 0.03, release: 0.14, makeupGain: 1.8 };
      next.bands.mid = { threshold: -20, knee: 8, ratio: 2.2, attack: 0.015, release: 0.15, makeupGain: 0.6 };
      next.bands.high = { threshold: -20, knee: 6, ratio: 2.4, attack: 0.006, release: 0.09, makeupGain: 0.9 };
      next.limiter.threshold = -0.8;
      break;

    case Genre.AFRO_FUSION:
      next.loudnessTarget = LoudnessTarget.STREAMING_LOUD;
      next.customLoudnessValue = -12;
      next.tonePreference = TonePreference.WARM;
      next.stereoWidth = StereoWidth.WIDE;
      next.subsonicFilterHz = 26;
      next.bassMonoFreqHz = 115;
      next.stereoWidthAmount = 115;
      next.eq = { bassFreq: 90, bassGain: 1.4, lowMidGain: -0.8, midGain: 0.5, presenceGain: 0.9, trebleFreq: 9500, trebleGain: 1.1 };
      next.midSideEq = { midBassGain: 0.6, midPresenceGain: 0.5, sideMudCut: -0.8, sideAirGain: 1.2 };
      next.dynamicEq = { deEsserAmount: 28, boxinessCutAmount: 22 };
      next.transientShaper = { lowAttack: 16, lowSustain: 0, midAttack: 10, midSustain: 0 };
      next.exciter = { subWarmth: 20, airSheen: 18 };
      next.saturation = { amount: 20, flavor: 'tape' };
      break;

    case Genre.HIGHLIFE:
      next.loudnessTarget = LoudnessTarget.STREAMING_STANDARD;
      next.customLoudnessValue = -13;
      next.tonePreference = TonePreference.VINTAGE;
      next.stereoWidth = StereoWidth.STANDARD;
      next.subsonicFilterHz = 30;
      next.bassMonoFreqHz = 100;
      next.stereoWidthAmount = 108;
      next.eq = { bassFreq: 105, bassGain: 1.2, lowMidGain: -0.4, midGain: 0.8, presenceGain: 0.7, trebleFreq: 8500, trebleGain: 0.6 };
      next.exciter = { subWarmth: 18, airSheen: 12 };
      next.saturation = { amount: 28, flavor: 'transformer' };
      next.bands.low.ratio = 2.4;
      next.bands.mid.ratio = 2.0;
      break;

    case Genre.TRAP:
    case Genre.DRILL:
      next.loudnessTarget = LoudnessTarget.CLUB;
      next.customLoudnessValue = -9;
      next.tonePreference = TonePreference.PUNCHY;
      next.stereoWidth = StereoWidth.STANDARD;
      next.subsonicFilterHz = 24;
      next.bassMonoFreqHz = 135;
      next.stereoWidthAmount = 110;
      next.eq = { bassFreq: 72, bassGain: 2.0, lowMidGain: -1.3, midGain: 0.3, presenceGain: 1.2, trebleFreq: 11000, trebleGain: 1.4 };
      next.midSideEq = { midBassGain: 1.1, midPresenceGain: 0.6, sideMudCut: -1.3, sideAirGain: 1.1 };
      next.dynamicEq = { deEsserAmount: 35, boxinessCutAmount: 30 };
      next.transientShaper = { lowAttack: 24, lowSustain: 6, midAttack: 18, midSustain: -4 };
      next.exciter = { subWarmth: 34, airSheen: 20 };
      next.saturation = { amount: 24, flavor: 'digital' };
      next.bands.low = { threshold: -18, knee: 6, ratio: 4.0, attack: 0.025, release: 0.13, makeupGain: 1.6 };
      next.bands.high = { threshold: -20, knee: 5, ratio: 2.6, attack: 0.005, release: 0.08, makeupGain: 0.8 };
      next.limiter.threshold = -0.8;
      break;

    case Genre.HIPHOP:
      next.loudnessTarget = LoudnessTarget.STREAMING_LOUD;
      next.customLoudnessValue = -11;
      next.tonePreference = TonePreference.PUNCHY;
      next.stereoWidth = StereoWidth.STANDARD;
      next.subsonicFilterHz = 26;
      next.bassMonoFreqHz = 125;
      next.stereoWidthAmount = 106;
      next.eq = { bassFreq: 82, bassGain: 1.6, lowMidGain: -0.9, midGain: 0.5, presenceGain: 1.0, trebleFreq: 9500, trebleGain: 0.9 };
      next.transientShaper = { lowAttack: 22, lowSustain: 0, midAttack: 15, midSustain: 0 };
      next.exciter = { subWarmth: 26, airSheen: 14 };
      next.saturation = { amount: 20, flavor: 'transformer' };
      break;

    case Genre.GOSPEL:
      next.loudnessTarget = LoudnessTarget.STREAMING_STANDARD;
      next.customLoudnessValue = -13;
      next.tonePreference = TonePreference.WARM;
      next.stereoWidth = StereoWidth.WIDE;
      next.eqPhaseMode = 'linear'; // Zero phase shift preserves choir & acoustic clarity
      next.subsonicFilterHz = 28;
      next.bassMonoFreqHz = 105;
      next.stereoWidthAmount = 116;
      next.eq = { bassFreq: 95, bassGain: 1.2, lowMidGain: -0.5, midGain: 0.7, presenceGain: 0.9, trebleFreq: 10000, trebleGain: 1.2 };
      next.dynamicEq = { deEsserAmount: 30, boxinessCutAmount: 18 };
      next.transientShaper = { lowAttack: 6, lowSustain: 0, midAttack: 4, midSustain: 4 };
      next.exciter = { subWarmth: 12, airSheen: 16 };
      next.saturation = { amount: 16, flavor: 'tube' };
      break;

    case Genre.JAZZ:
    case Genre.CLASSICAL:
    case Genre.AMBIENT:
      next.loudnessTarget = LoudnessTarget.VINYL;
      next.customLoudnessValue = -16;
      next.tonePreference = TonePreference.BALANCED;
      next.stereoWidth = StereoWidth.STANDARD;
      next.eqPhaseMode = 'linear'; // True linear-phase zero shift for acoustic & orchestral instruments
      next.subsonicFilterHz = 22;
      next.bassMonoFreqHz = 80;
      next.stereoWidthAmount = 104;
      next.eq = { bassFreq: 90, bassGain: 0.4, lowMidGain: -0.2, midGain: 0.2, presenceGain: 0.3, trebleFreq: 11000, trebleGain: 0.6 };
      next.dynamicEq = { deEsserAmount: 10, boxinessCutAmount: 10 };
      next.transientShaper = { lowAttack: 0, lowSustain: 0, midAttack: 0, midSustain: 0 };
      next.exciter = { subWarmth: 0, airSheen: 8 };
      next.saturation = { amount: 8, flavor: 'tube' };
      next.bands.low.ratio = 1.6;
      next.bands.mid.ratio = 1.5;
      next.bands.high.ratio = 1.5;
      next.limiter.threshold = -1.2;
      break;

    case Genre.POP:
      next.loudnessTarget = LoudnessTarget.STREAMING_LOUD;
      next.customLoudnessValue = -11;
      next.tonePreference = TonePreference.BRIGHT;
      next.stereoWidth = StereoWidth.WIDE;
      next.subsonicFilterHz = 30;
      next.bassMonoFreqHz = 115;
      next.stereoWidthAmount = 116;
      next.eq = { bassFreq: 95, bassGain: 1.0, lowMidGain: -1.0, midGain: 0.4, presenceGain: 1.2, trebleFreq: 10000, trebleGain: 1.6 };
      next.dynamicEq = { deEsserAmount: 35, boxinessCutAmount: 25 };
      next.exciter = { subWarmth: 16, airSheen: 24 };
      next.saturation = { amount: 16, flavor: 'tape' };
      break;

    case Genre.HOUSE:
    case Genre.EDM:
    case Genre.TECHNO:
    case Genre.DRUM_AND_BASS:
      next.loudnessTarget = LoudnessTarget.CLUB;
      next.customLoudnessValue = -8.5;
      next.tonePreference = TonePreference.PUNCHY;
      next.stereoWidth = StereoWidth.WIDE;
      next.subsonicFilterHz = 26;
      next.bassMonoFreqHz = 130;
      next.stereoWidthAmount = 120;
      next.eq = { bassFreq: 80, bassGain: 1.8, lowMidGain: -1.2, midGain: 0.2, presenceGain: 1.1, trebleFreq: 10500, trebleGain: 1.5 };
      next.transientShaper = { lowAttack: 24, lowSustain: -4, midAttack: 16, midSustain: 0 };
      next.exciter = { subWarmth: 26, airSheen: 22 };
      next.saturation = { amount: 20, flavor: 'tape' };
      next.limiter.threshold = -0.8;
      break;

    default:
      break;
  }

  next.bassBoost = next.eq.bassGain;
  next.trebleBoost = next.eq.trebleGain;
  next.saturationAmount = next.saturation.amount;
  return next;
}

export function resolveEffectiveSettings(settings: MasteringSettings): MasteringSettings {
  const out: MasteringSettings = {
    ...settings,
    eq: { ...settings.eq },
    midSideEq: { ...settings.midSideEq },
    dynamicEq: { ...settings.dynamicEq },
    transientShaper: { ...settings.transientShaper },
    exciter: { ...settings.exciter },
    vinylMode: { ...settings.vinylMode },
    saturation: { ...settings.saturation },
    crossover: { ...settings.crossover },
    bands: {
      low: { ...settings.bands.low },
      mid: { ...settings.bands.mid },
      high: { ...settings.bands.high },
    },
    limiter: { ...settings.limiter },
    restoration: { ...settings.restoration },
  };

  switch (settings.tonePreference) {
    case TonePreference.WARM:
      out.eq.bassGain += 0.6;
      out.eq.trebleGain -= 0.4;
      out.saturation.amount = Math.min(100, out.saturation.amount + 8);
      break;
    case TonePreference.BRIGHT:
      out.eq.presenceGain += 0.7;
      out.eq.trebleGain += 1.0;
      out.eq.lowMidGain -= 0.3;
      out.exciter.airSheen = Math.min(100, out.exciter.airSheen + 10);
      break;
    case TonePreference.PUNCHY:
      out.bands.low.ratio = Math.min(8, out.bands.low.ratio + 0.8);
      out.bands.low.attack = Math.max(0.015, out.bands.low.attack + 0.008);
      out.transientShaper.lowAttack = Math.min(100, out.transientShaper.lowAttack + 12);
      out.transientShaper.midAttack = Math.min(100, out.transientShaper.midAttack + 8);
      out.eq.bassGain += 0.5;
      out.eq.presenceGain += 0.5;
      break;
    case TonePreference.VINTAGE:
      out.saturation.flavor = 'tube';
      out.saturation.amount = Math.min(100, out.saturation.amount + 16);
      out.eq.midGain += 0.6;
      out.eq.trebleGain -= 0.7;
      break;
    default:
      break;
  }

  switch (settings.stereoWidth) {
    case StereoWidth.WIDE:
      out.stereoWidthAmount = Math.max(out.stereoWidthAmount, 122);
      break;
    case StereoWidth.FOCUSED:
      out.stereoWidthAmount = Math.min(out.stereoWidthAmount, 88);
      break;
    case StereoWidth.MONO_COMPATIBLE:
      out.stereoWidthAmount = Math.min(out.stereoWidthAmount, 75);
      out.bassMonoFreqHz = Math.max(out.bassMonoFreqHz, 150);
      break;
    default:
      break;
  }

  // Vinyl Pre-Master Engine enforces lathe-safe mono crossover, HF sibilance limiting, and ceiling
  if (out.vinylMode.enabled || out.loudnessTarget === LoudnessTarget.VINYL) {
    out.vinylMode.enabled = true;
    out.bassMonoFreqHz = Math.max(out.bassMonoFreqHz, out.vinylMode.ellipticalMonoHz || 150);
    out.limiter.threshold = Math.min(out.limiter.threshold, -1.2);
    out.dynamicEq.deEsserAmount = Math.max(out.dynamicEq.deEsserAmount, out.vinylMode.hfDeEssAmount || 45);
  }

  return out;
}

export function buildAdaptiveVariations(
  baseSettings: MasteringSettings,
  analysis?: AudioAnalysis | null
): MasteringVariation[] {
  const targetLufs = parseTargetLufs(baseSettings.loudnessTarget, baseSettings.customLoudnessValue);

  let autoDeClip = baseSettings.restoration.deClip;
  let autoBassNudge = 0;
  let autoHighNudge = 0;
  let autoLowMidCut = 0;

  if (analysis) {
    if (analysis.clippedSamples > 25 && autoDeClip === 0) {
      autoDeClip = Math.min(55, Math.round(20 + Math.log10(analysis.clippedSamples) * 10));
    }
    const lowRatio = analysis.spectralBalance.sub + analysis.spectralBalance.bass;
    const highRatio = analysis.spectralBalance.presence + analysis.spectralBalance.air;
    const lowMidRatio = analysis.spectralBalance.lowMid;

    if (lowRatio < 0.22) autoBassNudge = 1.0;
    else if (lowRatio > 0.48) autoBassNudge = -1.0;

    if (highRatio < 0.14) autoHighNudge = 1.0;
    else if (highRatio > 0.34) autoHighNudge = -0.8;

    if (lowMidRatio > 0.24) autoLowMidCut = -0.9;
  }

  const cloneWith = (patch: Partial<MasteringSettings>): MasteringSettings => ({
    ...baseSettings,
    ...patch,
    eq: {
      ...baseSettings.eq,
      bassGain: clamp(baseSettings.eq.bassGain + autoBassNudge, -6, 6),
      lowMidGain: clamp(baseSettings.eq.lowMidGain + autoLowMidCut, -6, 6),
      trebleGain: clamp(baseSettings.eq.trebleGain + autoHighNudge, -6, 6),
      ...(patch.eq || {}),
    },
    midSideEq: { ...baseSettings.midSideEq, ...(patch.midSideEq || {}) },
    dynamicEq: { ...baseSettings.dynamicEq, ...(patch.dynamicEq || {}) },
    transientShaper: { ...baseSettings.transientShaper, ...(patch.transientShaper || {}) },
    exciter: { ...baseSettings.exciter, ...(patch.exciter || {}) },
    vinylMode: { ...baseSettings.vinylMode, ...(patch.vinylMode || {}) },
    saturation: { ...baseSettings.saturation, ...(patch.saturation || {}) },
    bands: {
      low: { ...baseSettings.bands.low, ...(patch.bands?.low || {}) },
      mid: { ...baseSettings.bands.mid, ...(patch.bands?.mid || {}) },
      high: { ...baseSettings.bands.high, ...(patch.bands?.high || {}) },
    },
    limiter: { ...baseSettings.limiter, ...(patch.limiter || {}) },
    restoration: {
      ...baseSettings.restoration,
      deClip: autoDeClip,
      ...(patch.restoration || {}),
    },
  });

  const balancedSettings = cloneWith({
    tonePreference: TonePreference.BALANCED,
    customLoudnessValue: targetLufs,
  });

  const warmSettings = cloneWith({
    tonePreference: TonePreference.WARM,
    stereoWidth: StereoWidth.WIDE,
    stereoWidthAmount: Math.min(138, baseSettings.stereoWidthAmount + 16),
    customLoudnessValue: targetLufs,
    eq: {
      ...baseSettings.eq,
      bassGain: clamp(baseSettings.eq.bassGain + autoBassNudge + 1.4, -6, 6),
      lowMidGain: clamp(baseSettings.eq.lowMidGain + autoLowMidCut - 0.2, -6, 6),
      midGain: clamp(baseSettings.eq.midGain + 0.6, -6, 6),
      presenceGain: clamp(baseSettings.eq.presenceGain - 0.4, -6, 6),
      trebleGain: clamp(baseSettings.eq.trebleGain + autoHighNudge + 0.5, -6, 6),
    },
    midSideEq: {
      ...baseSettings.midSideEq,
      midBassGain: clamp(baseSettings.midSideEq.midBassGain + 0.8, -6, 6),
      sideAirGain: clamp(baseSettings.midSideEq.sideAirGain + 1.0, -6, 6),
    },
    exciter: {
      subWarmth: Math.min(80, baseSettings.exciter.subWarmth + 18),
      airSheen: Math.min(80, baseSettings.exciter.airSheen + 10),
    },
    saturation: {
      flavor: 'tube',
      amount: Math.min(62, Math.max(28, baseSettings.saturation.amount + 18)),
    },
  });

  const punchySettings = cloneWith({
    tonePreference: TonePreference.PUNCHY,
    stereoWidth: StereoWidth.STANDARD,
    stereoWidthAmount: Math.min(125, baseSettings.stereoWidthAmount + 6),
    customLoudnessValue: Math.max(-24, Math.min(-7, targetLufs + 1.4)),
    loudnessTarget: LoudnessTarget.CUSTOM,
    eq: {
      ...baseSettings.eq,
      bassGain: clamp(baseSettings.eq.bassGain + autoBassNudge + 1.5, -6, 6),
      lowMidGain: clamp(baseSettings.eq.lowMidGain + autoLowMidCut - 1.1, -6, 6),
      midGain: clamp(baseSettings.eq.midGain + 0.4, -6, 6),
      presenceGain: clamp(baseSettings.eq.presenceGain + 1.3, -6, 6),
      trebleGain: clamp(baseSettings.eq.trebleGain + autoHighNudge + 1.5, -6, 6),
    },
    transientShaper: {
      lowAttack: Math.min(100, baseSettings.transientShaper.lowAttack + 24),
      lowSustain: baseSettings.transientShaper.lowSustain,
      midAttack: Math.min(100, baseSettings.transientShaper.midAttack + 18),
      midSustain: baseSettings.transientShaper.midSustain,
    },
    exciter: {
      subWarmth: Math.min(80, baseSettings.exciter.subWarmth + 14),
      airSheen: Math.min(80, baseSettings.exciter.airSheen + 16),
    },
    saturation: {
      flavor: 'transformer',
      amount: Math.min(58, Math.max(24, baseSettings.saturation.amount + 12)),
    },
    bands: {
      low: { ...baseSettings.bands.low, threshold: -18, ratio: 3.8, attack: 0.028, makeupGain: 1.6 },
      mid: { ...baseSettings.bands.mid, threshold: -18, ratio: 2.8, attack: 0.018, makeupGain: 1.0 },
      high: { ...baseSettings.bands.high, threshold: -20, ratio: 2.5, attack: 0.008, makeupGain: 1.0 },
    },
    limiter: {
      ...baseSettings.limiter,
      threshold: Math.max(-1.0, baseSettings.limiter.threshold),
    },
  });

  return [
    {
      id: 'balanced',
      name: 'Balanced',
      subtitle: 'Clean · Streaming Ready',
      description: 'Clean, natural balance with clear vocals and tight bass for Spotify and Apple Music.',
      settings: balancedSettings,
    },
    {
      id: 'warm',
      name: 'Warm',
      subtitle: 'Full Bass · Smooth Vocals',
      description: 'Richer low-end warmth, silkier highs, and wider stereo feel for headphones and speakers.',
      settings: warmSettings,
    },
    {
      id: 'punchy',
      name: 'Punchy',
      subtitle: 'Hard Drums · Club Energy',
      description: 'Harder kick and log-drum snap with extra loudness built for clubs, cars, and loud playlists.',
      settings: punchySettings,
    },
  ];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}
