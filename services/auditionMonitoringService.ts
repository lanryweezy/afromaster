import { AudioAnalysis } from '../types';

export type StreamingPlatformId =
  | 'bypass'
  | 'spotify'
  | 'apple_music'
  | 'youtube'
  | 'tiktok'
  | 'club_pa';

export interface StreamingPlatformSpec {
  id: StreamingPlatformId;
  name: string;
  shortLabel: string;
  targetLufs: number | null;
  allowsTurnUp: boolean;
  maxTurnUpDb: number;
  ceilingDbTp: number;
  note: string;
}

export const STREAMING_PLATFORMS: StreamingPlatformSpec[] = [
  {
    id: 'bypass',
    name: 'Studio Raw',
    shortLabel: 'Raw Master',
    targetLufs: null,
    allowsTurnUp: false,
    maxTurnUpDb: 0,
    ceilingDbTp: 0,
    note: 'True unnormalized export level (0.0 dB offset).',
  },
  {
    id: 'spotify',
    name: 'Spotify',
    shortLabel: 'Spotify -14',
    targetLufs: -14,
    allowsTurnUp: true,
    maxTurnUpDb: 6,
    ceilingDbTp: -1.0,
    note: 'Normalizes to -14 LUFS; applies -1 dBTP limiter headroom when turning quiet tracks up.',
  },
  {
    id: 'apple_music',
    name: 'Apple Music',
    shortLabel: 'Apple -16',
    targetLufs: -16,
    allowsTurnUp: true,
    maxTurnUpDb: 6,
    ceilingDbTp: -1.0,
    note: 'Apple Sound Check normalizes playback to -16 LUFS.',
  },
  {
    id: 'youtube',
    name: 'YouTube',
    shortLabel: 'YouTube -14',
    targetLufs: -14,
    allowsTurnUp: false,
    maxTurnUpDb: 0,
    ceilingDbTp: -1.0,
    note: 'Turns loud tracks down to -14 LUFS; never turns quiet tracks up.',
  },
  {
    id: 'tiktok',
    name: 'TikTok / Reels',
    shortLabel: 'TikTok -14',
    targetLufs: -14,
    allowsTurnUp: true,
    maxTurnUpDb: 3,
    ceilingDbTp: -1.0,
    note: 'Mobile feed normalization (~-14 LUFS) with aggressive peak protection.',
  },
  {
    id: 'club_pa',
    name: 'Club PA',
    shortLabel: 'Club -8',
    targetLufs: -8,
    allowsTurnUp: true,
    maxTurnUpDb: 6,
    ceilingDbTp: -0.3,
    note: 'Simulates DJ mixer trim pushing into a competitive -8 LUFS club rig.',
  },
];

export interface PlatformNormalizationResult {
  platform: StreamingPlatformSpec;
  gainDb: number;
  linearGain: number;
  effectiveLufs: number;
  effectiveTruePeakDb: number;
  statusLabel: string;
  hasWarning: boolean;
}

/**
 * Computes exact streaming-platform loudness normalization gain adjustment
 * from real measured ITU-R BS.1770-4 integrated LUFS and 4x True Peak.
 */
export function computePlatformNormalization(
  platformId: StreamingPlatformId,
  analysis: AudioAnalysis | null
): PlatformNormalizationResult {
  const platform =
    STREAMING_PLATFORMS.find((p) => p.id === platformId) || STREAMING_PLATFORMS[0];

  if (!analysis || platform.targetLufs === null) {
    return {
      platform,
      gainDb: 0,
      linearGain: 1,
      effectiveLufs: analysis?.integratedLufs ?? -14,
      effectiveTruePeakDb: analysis?.truePeakDb ?? -1,
      statusLabel: '0.0 dB (Raw)',
      hasWarning: false,
    };
  }

  let deltaDb = platform.targetLufs - analysis.integratedLufs;

  if (deltaDb > 0) {
    if (!platform.allowsTurnUp) {
      deltaDb = 0;
    } else {
      // Respect ceiling headroom so quiet masters don't clip when turned up
      const headroomDb = Math.max(0, platform.ceilingDbTp - analysis.truePeakDb);
      deltaDb = Math.min(deltaDb, platform.maxTurnUpDb, headroomDb);
    }
  } else {
    deltaDb = Math.max(-18, deltaDb);
  }

  const effectiveLufs = analysis.integratedLufs + deltaDb;
  const effectiveTruePeakDb = analysis.truePeakDb + deltaDb;
  const rounded = Math.round(deltaDb * 10) / 10;
  const sign = rounded > 0 ? '+' : '';
  const statusLabel =
    Math.abs(rounded) < 0.05
      ? '0.0 dB (On Target)'
      : rounded < 0
      ? `${rounded.toFixed(1)} dB Turn-Down`
      : `${sign}${rounded.toFixed(1)} dB Turn-Up`;

  const hasWarning =
    rounded <= -4.5 || effectiveTruePeakDb > platform.ceilingDbTp + 0.15;

  return {
    platform,
    gainDb: deltaDb,
    linearGain: Math.pow(10, deltaDb / 20),
    effectiveLufs,
    effectiveTruePeakDb,
    statusLabel,
    hasWarning,
  };
}

export type MonitorEmulationId =
  | 'studio'
  | 'phone'
  | 'car'
  | 'club_mono'
  | 'airpods'
  | 'lossy_128';

export interface MonitorEmulationSpec {
  id: MonitorEmulationId;
  name: string;
  shortLabel: string;
  detail: string;
}

export const MONITOR_EMULATIONS: MonitorEmulationSpec[] = [
  {
    id: 'studio',
    name: 'Studio Monitors',
    shortLabel: 'Studio Flat',
    detail: 'Full-range flat stereo reference (20 Hz – 20 kHz)',
  },
  {
    id: 'phone',
    name: 'Phone Speaker',
    shortLabel: 'Phone',
    detail: '340 Hz HPF · 1.4 kHz enclosure resonance · 7.5 kHz LPF · Mono fold',
  },
  {
    id: 'car',
    name: 'Car Audio',
    shortLabel: 'Car Cabin',
    detail: '+4.5 dB 68 Hz cabin sub · 160 Hz door boom · -2 dB road-noise mid dip',
  },
  {
    id: 'club_mono',
    name: 'Mono Club PA',
    shortLabel: 'Mono Club PA',
    detail: 'Strict L+R Mono fold (phase check) · +4 dB 55 Hz sub stack · 2.8 kHz horn',
  },
  {
    id: 'airpods',
    name: 'AirPods / Earbuds',
    shortLabel: 'AirPods',
    detail: 'Consumer V-curve (+2.5 dB 85 Hz · +3.2 dB 3.2 kHz ear-canal boost)',
  },
  {
    id: 'lossy_128',
    name: '128 kbps AAC / MP3',
    shortLabel: '128k Codec',
    detail: '15.6 kHz brickwall cutoff · MDCT quantization grit · HF joint-stereo narrow',
  },
];

function makeQuantizationCurve(bits = 11): Float32Array<ArrayBuffer> {
  const samples = 2048;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const levels = Math.pow(2, bits - 1);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    // Blend subtle MDCT-like quantization step noise with clean signal
    const quantized = Math.round(x * levels) / levels;
    curve[i] = x * 0.72 + quantized * 0.28;
  }
  return curve;
}

function makeLinearCurve(): Float32Array<ArrayBuffer> {
  const samples = 256;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  for (let i = 0; i < samples; i++) {
    curve[i] = (i * 2) / samples - 1;
  }
  return curve;
}

/**
 * Real-time Web Audio monitoring chain for Speaker & Lossy Codec Emulation.
 * Supports glitch-free live switching without restarting AudioBufferSourceNode.
 */
export class AuditionMonitorChain {
  public readonly input: GainNode;
  public readonly output: GainNode;

  private ctx: AudioContext;
  private hpf1: BiquadFilterNode;
  private hpf2: BiquadFilterNode;
  private lowShelf: BiquadFilterNode;
  private bell1: BiquadFilterNode;
  private bell2: BiquadFilterNode;
  private lpf1: BiquadFilterNode;
  private lpf2: BiquadFilterNode;
  private shaper: WaveShaperNode;
  private comp: DynamicsCompressorNode;

  // Stereo vs Mono Matrix
  private stereoPathGain: GainNode;
  private monoPathGain: GainNode;
  private monoSumNode: GainNode;

  private linearCurve: Float32Array<ArrayBuffer>;
  private codecCurve: Float32Array<ArrayBuffer>;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();

    this.hpf1 = ctx.createBiquadFilter();
    this.hpf2 = ctx.createBiquadFilter();
    this.lowShelf = ctx.createBiquadFilter();
    this.bell1 = ctx.createBiquadFilter();
    this.bell2 = ctx.createBiquadFilter();
    this.lpf1 = ctx.createBiquadFilter();
    this.lpf2 = ctx.createBiquadFilter();
    this.shaper = ctx.createWaveShaper();
    this.comp = ctx.createDynamicsCompressor();

    this.hpf1.type = 'highpass';
    this.hpf2.type = 'highpass';
    this.lowShelf.type = 'lowshelf';
    this.bell1.type = 'peaking';
    this.bell2.type = 'peaking';
    this.lpf1.type = 'lowpass';
    this.lpf2.type = 'lowpass';

    this.linearCurve = makeLinearCurve();
    this.codecCurve = makeQuantizationCurve(9.5);
    this.shaper.curve = this.linearCurve;

    this.stereoPathGain = ctx.createGain();
    this.monoPathGain = ctx.createGain();
    this.monoSumNode = ctx.createGain();
    this.monoSumNode.channelCount = 1;
    this.monoSumNode.channelCountMode = 'explicit';
    this.monoSumNode.channelInterpretation = 'speakers';

    // Chain: input -> filters -> shaper -> comp -> (stereoPath | monoSum) -> output
    this.input.connect(this.hpf1);
    this.hpf1.connect(this.hpf2);
    this.hpf2.connect(this.lowShelf);
    this.lowShelf.connect(this.bell1);
    this.bell1.connect(this.bell2);
    this.bell2.connect(this.lpf1);
    this.lpf1.connect(this.lpf2);
    this.lpf2.connect(this.shaper);
    this.shaper.connect(this.comp);

    this.comp.connect(this.stereoPathGain);
    this.stereoPathGain.connect(this.output);

    this.comp.connect(this.monoSumNode);
    this.monoSumNode.connect(this.monoPathGain);
    this.monoPathGain.connect(this.output);

    this.setMode('studio');
  }

  setMode(mode: MonitorEmulationId): void {
    const t = this.ctx.currentTime;
    const smooth = 0.025;

    // Reset neutral defaults
    let hpfHz = 12;
    let lpfHz = 20500;
    let lowShelfHz = 80;
    let lowShelfDb = 0;
    let bell1Hz = 500;
    let bell1Db = 0;
    let bell1Q = 1.0;
    let bell2Hz = 3000;
    let bell2Db = 0;
    let bell2Q = 1.0;
    let monoMix = 0; // 0 = full stereo, 1 = strict mono
    let useCodecCurve = false;
    let compThresh = -1;
    let compRatio = 1.1;

    switch (mode) {
      case 'phone':
        hpfHz = 340;
        lpfHz = 7600;
        bell1Hz = 1400;
        bell1Db = 4.5;
        bell1Q = 1.4;
        bell2Hz = 3600;
        bell2Db = 2.0;
        bell2Q = 1.2;
        monoMix = 0.9;
        compThresh = -12;
        compRatio = 3.5;
        break;

      case 'car':
        hpfHz = 32;
        lpfHz = 13500;
        lowShelfHz = 72;
        lowShelfDb = 4.5;
        bell1Hz = 550;
        bell1Db = -2.2;
        bell1Q = 0.9;
        bell2Hz = 165;
        bell2Db = 2.0;
        bell2Q = 1.3;
        monoMix = 0.15;
        break;

      case 'club_mono':
        hpfHz = 30;
        lpfHz = 14500;
        lowShelfHz = 58;
        lowShelfDb = 4.0;
        bell1Hz = 280;
        bell1Db = -1.2;
        bell1Q = 1.2;
        bell2Hz = 2800;
        bell2Db = 1.6;
        bell2Q = 1.1;
        monoMix = 1.0; // Strict Mono Club PA fold-down
        compThresh = -8;
        compRatio = 2.4;
        break;

      case 'airpods':
        hpfHz = 28;
        lpfHz = 18500;
        lowShelfHz = 90;
        lowShelfDb = 2.5;
        bell1Hz = 450;
        bell1Db = -1.5;
        bell1Q = 1.0;
        bell2Hz = 3200;
        bell2Db = 3.2;
        bell2Q = 1.3;
        monoMix = 0;
        break;

      case 'lossy_128':
        hpfHz = 24;
        lpfHz = 15600; // 128 kbps AAC/MP3 spectral brickwall cutoff
        bell1Hz = 4200;
        bell1Db = -0.8;
        bell1Q = 1.5;
        bell2Hz = 11500;
        bell2Db = -2.2;
        bell2Q = 0.9;
        monoMix = 0.25; // Joint-stereo narrowing
        useCodecCurve = true;
        break;

      case 'studio':
      default:
        break;
    }

    const nyq = Math.min(20500, this.ctx.sampleRate * 0.48);
    this.hpf1.frequency.setTargetAtTime(Math.min(nyq, hpfHz), t, smooth);
    this.hpf2.frequency.setTargetAtTime(Math.min(nyq, hpfHz), t, smooth);
    this.lpf1.frequency.setTargetAtTime(Math.min(nyq, lpfHz), t, smooth);
    this.lpf2.frequency.setTargetAtTime(Math.min(nyq, lpfHz), t, smooth);

    this.lowShelf.frequency.setTargetAtTime(lowShelfHz, t, smooth);
    this.lowShelf.gain.setTargetAtTime(lowShelfDb, t, smooth);

    this.bell1.frequency.setTargetAtTime(bell1Hz, t, smooth);
    this.bell1.gain.setTargetAtTime(bell1Db, t, smooth);
    this.bell1.Q.setTargetAtTime(bell1Q, t, smooth);

    this.bell2.frequency.setTargetAtTime(bell2Hz, t, smooth);
    this.bell2.gain.setTargetAtTime(bell2Db, t, smooth);
    this.bell2.Q.setTargetAtTime(bell2Q, t, smooth);

    this.shaper.curve = useCodecCurve ? this.codecCurve : this.linearCurve;
    this.comp.threshold.setTargetAtTime(compThresh, t, smooth);
    this.comp.ratio.setTargetAtTime(compRatio, t, smooth);

    this.stereoPathGain.gain.setTargetAtTime(1 - monoMix, t, smooth);
    this.monoPathGain.gain.setTargetAtTime(monoMix, t, smooth);
  }

  dispose(): void {
    try {
      this.input.disconnect();
      this.output.disconnect();
    } catch {
      // Ignore already disconnected nodes
    }
  }
}

/**
 * Finds the highest-energy chorus/drop section of an AudioBuffer for quick Loop Region selection.
 */
export function detectPeakChorusLoopRegion(
  buffer: AudioBuffer | null,
  targetDurationSec = 16
): { start: number; end: number } {
  if (!buffer || buffer.duration <= 0) {
    return { start: 0.25, end: 0.65 };
  }
  const dur = buffer.duration;
  const winSec = Math.min(targetDurationSec, Math.max(2, dur * 0.45));
  if (dur <= winSec * 1.1) {
    return { start: 0.1, end: 0.9 };
  }

  const chL = buffer.getChannelData(0);
  const chR = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : chL;
  const fs = buffer.sampleRate;
  const stepSec = Math.max(0.5, winSec / 8);
  const stepSamples = Math.floor(stepSec * fs);
  const winSamples = Math.floor(winSec * fs);

  let bestStart = Math.floor(chL.length * 0.25);
  let bestEnergy = -1;

  for (let s = 0; s + winSamples <= chL.length; s += stepSamples) {
    let e = 0;
    const stride = Math.max(1, Math.floor(winSamples / 2000));
    for (let i = s; i < s + winSamples; i += stride) {
      const m = 0.5 * (chL[i] + chR[i]);
      e += m * m;
    }
    if (e > bestEnergy) {
      bestEnergy = e;
      bestStart = s;
    }
  }

  return {
    start: Math.max(0, Math.min(0.95, bestStart / chL.length)),
    end: Math.max(0.05, Math.min(1, (bestStart + winSamples) / chL.length)),
  };
}
