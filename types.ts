import { Genre, LoudnessTarget, TonePreference, StereoWidth } from './constants';
export { Genre, LoudnessTarget, TonePreference, StereoWidth } from './constants';

export enum AppPage {
  LANDING = 'LANDING',
  UPLOAD = 'UPLOAD',
  SETTINGS = 'SETTINGS',
  PROCESSING = 'PROCESSING',
  PREVIEW = 'PREVIEW',
  DOWNLOAD = 'DOWNLOAD',
  DASHBOARD = 'DASHBOARD',
  AUTH = 'AUTH',
  BUY_CREDITS = 'BUY_CREDITS',
  BLOG = 'BLOG',
  LEGAL = 'LEGAL',
  TOOLS = 'TOOLS',
}

export type LegalSection = 'terms' | 'privacy' | 'refunds' | 'support';
export type ToolSlug =
  | 'loudness-checker'
  | 'mix-check'
  | 'bpm-key-finder'
  | 'remove-noise'
  | 'release-checklist';

export type SaturationFlavor = 'tape' | 'tube' | 'transformer' | 'digital';
export type ExportBitDepth = 16 | 24 | 32;
export type ExportFormat = 'wav' | 'flac' | 'mp3';
export type ExportSampleRate = 44100 | 48000 | 96000;
export type EqPhaseMode = 'minimum' | 'linear';

export interface ReleaseMetadata {
  title: string;
  artist: string;
  album: string;
  producer: string;
  isrc: string;
  year: string;
  genre: string;
  coverArtBytes?: Uint8Array | null;
  coverArtMime?: string;
  coverArtDataUrl?: string;
}

export interface SpectralBands {
  sub: number;       // 20 - 60 Hz
  bass: number;      // 60 - 160 Hz
  lowMid: number;    // 160 - 400 Hz
  mid: number;       // 400 - 1200 Hz
  upperMid: number;  // 1200 - 3500 Hz
  presence: number;  // 3500 - 8000 Hz
  air: number;       // 8000 - 20000 Hz
  low: number;
  high: number;
}

export type DiagnosticSeverity = 'ok' | 'warning' | 'critical';

export interface MixHealthIssue {
  id: string;
  title: string;
  detail: string;
  severity: DiagnosticSeverity;
  autoFixLabel: string;
}

export interface MixHealthReport {
  score: number;              // 0 - 100 mix readiness score
  lrBalanceDb: number;        // Left minus Right RMS in dB (+ = left louder)
  subBassCorrelation: number; // Stereo correlation strictly below 120 Hz (-1 to +1)
  sub30HzRumbleRatio: number; // Ratio of <30Hz energy to 30-120Hz bass energy
  recommendedPreGainDb: number; // Optimal auto gain-staging trim (dB)
  issues: MixHealthIssue[];
}

export interface AudioAnalysis {
  integratedLufs: number;    // ITU-R BS.1770-4 gated integrated loudness
  shortTermMaxLufs: number;  // Max 3-second short-term LUFS
  loudnessRange: number;     // LRA (dB)
  truePeakDb: number;        // 4x oversampled true peak (dBTP)
  samplePeakDb: number;      // Sample peak (dBFS)
  dynamicRange: number;      // PLR (TruePeak - Integrated LUFS)
  crestFactorDb: number;     // Peak-to-RMS ratio (dB)
  rmsDb: number;             // Unweighted RMS (dBFS)
  stereoCorrelation: number; // -1 (out of phase) to +1 (mono)
  stereoWidthRatio: number;  // 0 (mono) to 1+ (wide)
  clippedSamples: number;    // Count of samples >= 0.999
  noiseFloorDb: number;      // Estimated noise floor (dBFS)
  spectralBalance: SpectralBands;
  mixHealth: MixHealthReport;
  duration: number;
  sampleRate: number;
  channels: number;
  // Loudness target calibration telemetry
  targetLufs?: number;
  loudnessTargetMet?: boolean;
  loudnessTargetNote?: string;
  // Backward-compatible aliases
  loudness: number;
  peak: number;
}

export interface BandDynamics {
  threshold: number;   // dBFS (-48 to 0)
  knee: number;        // dB (0 to 24)
  ratio: number;       // 1 to 12
  attack: number;      // seconds (0.001 to 0.1)
  release: number;     // seconds (0.02 to 0.8)
  makeupGain: number;  // dB (-6 to +12)
}

export interface DynamicEqSettings {
  deEsserAmount: number;     // 0 - 100 (5-8 kHz dynamic sibilance taming)
  boxinessCutAmount: number; // 0 - 100 (250-450 Hz dynamic buildup taming)
}

export interface TransientShaperSettings {
  lowAttack: number;   // -100 to +100 (kick / log-drum punch)
  lowSustain: number;  // -100 to +100 (sub tail control)
  midAttack: number;   // -100 to +100 (snare / rimshot / vocal snap)
  midSustain: number;  // -100 to +100 (room / body sustain)
}

export interface MidSideEqSettings {
  midBassGain: number;      // -6 to +6 dB @ 100 Hz on Mid channel
  midPresenceGain: number;  // -6 to +6 dB @ 2.8 kHz on Mid channel
  sideMudCut: number;       // -6 to +6 dB @ 220 Hz on Side channel
  sideAirGain: number;      // -6 to +6 dB @ 8.5 kHz on Side channel
}

export interface HarmonicExciterSettings {
  subWarmth: number; // 0 - 100 (40-90 Hz harmonic generation for phone/club bass translation)
  airSheen: number;  // 0 - 100 (8-16 kHz upper-harmonic sparkle)
}

export interface VinylPreMasterSettings {
  enabled: boolean;
  ellipticalMonoHz: number;  // default 150 Hz
  hfDeEssAmount: number;     // 0 - 100 (vinyl sibilance / inner-groove protection)
}

export type CuratedReferenceId =
  | 'lagos-club-afrobeats'
  | 'joburg-private-amapiano'
  | 'uk-afroswing'
  | 'atlanta-trap'
  | 'alte-rnb';

export interface SmartReferenceMatchSettings {
  matchEq: boolean;          // 7-band FFT EQ spectral curve match
  matchLoudness: boolean;    // Match reference integrated LUFS (Pro)
  matchDynamics: boolean;    // Match reference dynamic range / PLR (Pro)
  matchStereoWidth: boolean; // Match reference stereo width profile (Pro)
  matchStrength: number;     // 0 - 100% convergence intensity
}

export interface MasteringSettings {
  genre: Genre;
  loudnessTarget: LoudnessTarget | string;
  tonePreference: TonePreference;
  stereoWidth: StereoWidth;
  customLoudnessValue: number;
  referenceTrackFile?: File | null;
  referenceTrackBuffer?: AudioBuffer | null;
  referenceTrackAnalysis?: AudioAnalysis | null;
  curatedReferenceId?: CuratedReferenceId | null;
  referenceMatch: SmartReferenceMatchSettings;

  // Input conditioning, Auto Gain-Staging & Channel Balance
  preGain: number;           // Linear multiplier (0.5 - 2.0)
  finalGain: number;         // Output trim (0.5 - 2.0)
  autoGainStaging: boolean;  // Normalize input into -18 LUFS / -3 dBTP analog sweet spot
  lrBalanceTrimDb: number;   // Compensate L/R drift (-3 to +3 dB; + boosts Right, - boosts Left)
  subsonicFilterHz: number;  // High-pass rumble filter (16 - 45 Hz)
  bassMonoFreqHz: number;    // Mono-below crossover (0 = off, 80 - 180 Hz)
  stereoWidthAmount: number; // 0 = mono, 100 = standard, 150 = wide

  // 5-band Mastering EQ + Phase Mode
  eqPhaseMode: EqPhaseMode;
  eq: {
    bassFreq: number;      // Low shelf Hz (40 - 250)
    bassGain: number;      // dB (-6 to +6)
    lowMidGain: number;    // 280 Hz bell dB (-6 to +6)
    midGain: number;       // 1.2 kHz bell dB (-6 to +6)
    presenceGain: number;  // 3.5 kHz bell dB (-6 to +6)
    trebleFreq: number;    // High shelf Hz (4000 - 14000)
    trebleGain: number;    // dB (-6 to +6)
  };

  // Advanced DSP Modules
  midSideEq: MidSideEqSettings;
  dynamicEq: DynamicEqSettings;
  transientShaper: TransientShaperSettings;
  exciter: HarmonicExciterSettings;
  vinylMode: VinylPreMasterSettings;

  // 4x Oversampled Harmonic saturation
  saturation: {
    amount: number;        // 0 - 100
    flavor: SaturationFlavor;
  };

  // 3-band Linkwitz-Riley LR4 multiband dynamics
  crossover: {
    lowMidHz: number;      // default 160 Hz
    midHighHz: number;     // default 3200 Hz
  };
  bands: {
    low: BandDynamics;
    mid: BandDynamics;
    high: BandDynamics;
  };

  // 4x True-peak lookahead brickwall limiter
  limiter: {
    threshold: number;     // True peak ceiling in dBTP (-3.0 to -0.1, default -1.0)
    attack: number;        // Lookahead/attack in seconds (default 0.005)
    release: number;       // Base release in seconds (default 0.085)
  };

  // Corrective restoration
  restoration: {
    deNoise: number;       // 0 - 100
    deClip: number;        // 0 - 100
    deReverb: number;      // 0 - 100
  };

  // Pre-master browser DeepFilterNet3 WASM noise & generator hum cleanup
  preMasterNoiseCleanup?: {
    enabled: boolean;
    autoDetected?: boolean;
    mode: 'vocal' | 'full-mix';
    strength: number; // 0 - 100
    humFrequency: 'off' | '50hz' | '60hz';
    rumbleFilter?: boolean;
  };

  // Mastering tier: 'standard' (1 credit) vs 'stem-aware' (2 credits: 4-stem split, vocal lift, log-drum tighten, recombine)
  masteringTier?: 'standard' | 'stem-aware';
  stemAwareOptions?: {
    vocalLiftDb: number;       // +1.5 to +2.5 dB target lift for buried vocals
    logDrumTighten: number;    // 0 - 100 kick/log-drum transient & mono sub tightness
    enginePreference?: 'auto' | 'gpu-worker' | 'local';
  };

  // Legacy / quick summary fields
  compressionAmount: number;
  saturationAmount: number;
  bassBoost: number;
  trebleBoost: number;
  aiSettingsApplied?: boolean;
}

export type MasteringTier = 'standard' | 'stem-aware';

export interface AIPreset {
  id?: string;
  name: string;
  description: string;
  tag?: string;
  settings: Partial<MasteringSettings>;
}

export type StemType = 'vocals' | 'drums' | 'bass' | 'instruments' | 'other';

export interface StemBusProcessing {
  enabled: boolean;
  intensity: number; // 0 - 100%
}

export interface Stem {
  id: string;
  file?: File;
  name: string;
  type: StemType;
  audioBuffer?: AudioBuffer | null;
  gain: number;
  muted?: boolean;
  solo?: boolean;
  busProcessing?: StemBusProcessing;
  analysis?: AudioAnalysis;
  isAiSeparated?: boolean;
}

export type AlbumTransitionMode = 'gap' | 'crossfade';

export interface AlbumTrackSequence {
  transitionMode: AlbumTransitionMode;
  gapSec: number;        // Silence gap after this track (0.0 - 5.0s, default 1.5s)
  crossfadeSec: number;  // Equal-power crossfade into next track (0.5 - 6.0s, default 2.0s)
  fadeInSec: number;     // Gentle track start fade (0.0 - 3.0s)
  fadeOutSec: number;    // Gentle track end fade (0.0 - 3.0s)
}

export interface UploadedTrack {
  id: string;
  file?: File;
  name: string;
  sizeBytes?: number;
  duration: number;
  audioBuffer: AudioBuffer;
  analysis: AudioAnalysis;
  stems?: Stem[];
  isStemMode?: boolean;
  aiStemsEngine?: 'stft-hpss-local' | 'onnx-webgpu';
  sequence?: AlbumTrackSequence;
  isDemo?: boolean;
}

export interface MasteringVariation {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  settings: MasteringSettings;
  audioBuffer?: AudioBuffer | null;
  analysis?: AudioAnalysis | null;
  projectBuffers?: Record<string, AudioBuffer>;
  projectAnalyses?: Record<string, AudioAnalysis>;
  stemGains?: Record<string, number>;
  stemEngineUsed?: 'bs-roformer-gpu' | 'htdemucs-v4-gpu' | 'browser-4stem-dsp' | null;
  vocalLiftAppliedDb?: number;
  noiseReducedDb?: number;
  noiseEngineUsed?: 'deepfilternet3-wasm' | 'spectral-wiener-dsp' | null;
}

export interface MasteredTrackInfo {
  id: string;
  name: string;
  duration: number;
  settings: MasteringSettings;
  masteredDate: string;
  variationName: string;
  beforeAnalysis?: AudioAnalysis;
  afterAnalysis?: AudioAnalysis;
  masteringReportNotes?: string;
  originalBuffer?: AudioBuffer;
  masteredBuffer?: AudioBuffer;
}

export type PlanTier = 'free' | 'ep' | 'pro' | 'label';

export type ProFeatureId =
  | 'ai_stem_separation'
  | 'smart_reference_match'
  | 'curated_reference_library'
  | 'stem_bus_processing'
  | 'album_sequencer';

export interface UserProfile {
  uid?: string;
  name: string;
  email: string;
  avatarUrl?: string;
  authProvider?: 'google' | 'email' | 'local';
  credits: number;
  plan: PlanTier;
  subscriptionBilling?: 'monthly' | 'pack';
  subscriptionRenewsAt?: string;
}

export interface ServerEntitlements {
  uid: string;
  credits: number;
  plan: PlanTier;
  unlockedProFeatures: ProFeatureId[];
  unlockedExports: string[];
  subscriptionBilling?: 'monthly' | 'pack';
  subscriptionRenewsAt?: string;
}

export interface PaymentTransaction {
  id: string;
  reference: string;
  planId: string;
  planName: string;
  creditsAdded: number;
  amountFormatted: string;
  currency: 'NGN' | 'USD';
  email: string;
  date: string;
  verifiedByServer: boolean;
  billingCycle?: 'one_time' | 'monthly';
  tierGranted?: PlanTier;
  entitlements?: ServerEntitlements;
}