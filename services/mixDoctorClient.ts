import {
  AudioAnalysis,
  Genre,
  LoudnessTarget,
  MasteringSettings,
  TonePreference,
} from '../types';
import { applyGenreProfile, applyMixHealthAutoFix } from './masteringPresets';

export type PreMasterActionId =
  | 'denoise_bedroom'
  | 'declip_peaks'
  | 'mono_sub_bass'
  | 'center_lr_balance'
  | 'highpass_rumble'
  | 'tame_sibilance'
  | 'lift_vocal_presence';

export interface PreMasterAction {
  id: PreMasterActionId;
  label: string;
  reason: string;
}

export interface MixDoctorResult {
  analysisMode: 'gemini_audio' | 'dsp_deterministic';
  readinessScore: number;
  readinessVerdict: 'ready' | 'fix_recommended' | 'needs_mix_work';
  detectedGenre: Genre;
  recommendedLoudness: LoudnessTarget;
  recommendedTone: TonePreference;
  chorusDropSec: number;
  vocalBalance: 'buried' | 'balanced' | 'forward' | 'instrumental';
  noiseSeverity: 'none' | 'mild' | 'heavy';
  preMasterActions: PreMasterAction[];
  artistFeedback: string[];
  metricsSummary: {
    integratedLufs: number;
    truePeakDb: number;
    dynamicRange: number;
    noiseFloorDb: number;
    spotifyDeltaDb: number;
    appleMusicDeltaDb: number;
  };
}

/**
 * Finds the loudest chorus/drop start time (seconds) and quietest non-silent intro/verse section
 * so Gemini Audio hears both full-arrangement energy and any background room noise.
 */
export function findKeyAudioMoments(buffer: AudioBuffer): {
  chorusDropSec: number;
  quietSampleSec: number;
} {
  const fs = buffer.sampleRate;
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
  const totalSec = Math.floor(buffer.duration);
  if (totalSec <= 16) return { chorusDropSec: 0, quietSampleSec: 0 };

  const secEnergy = new Float32Array(totalSec);
  for (let s = 0; s < totalSec; s++) {
    const start = s * fs;
    const end = Math.min(ch0.length, start + fs);
    let sq = 0;
    const stride = Math.max(1, Math.floor((end - start) / 1000));
    let cnt = 0;
    for (let i = start; i < end; i += stride) {
      const m = 0.5 * (ch0[i] + ch1[i]);
      sq += m * m;
      cnt++;
    }
    secEnergy[s] = cnt > 0 ? Math.sqrt(sq / cnt) : 0;
  }

  // Loudest 12-second rolling window = chorus/drop
  const win = Math.min(12, totalSec);
  let bestSum = -1;
  let bestStart = 0;
  for (let s = 0; s <= totalSec - win; s++) {
    let sum = 0;
    for (let k = 0; k < win; k++) sum += secEnergy[s + k];
    if (sum > bestSum) {
      bestSum = sum;
      bestStart = s;
    }
  }

  // Quietest audible 4-second window (above digital silence) to spot room hum/hiss
  let quietStart = 0;
  let quietVal = Infinity;
  for (let s = 0; s <= totalSec - 4; s++) {
    const e = (secEnergy[s] + secEnergy[s + 1] + secEnergy[s + 2] + secEnergy[s + 3]) / 4;
    if (e > 0.0005 && e < quietVal) {
      quietVal = e;
      quietStart = s;
    }
  }

  return {
    chorusDropSec: bestStart,
    quietSampleSec: quietVal < Infinity ? quietStart : 0,
  };
}

/**
 * Encodes a tiny 16 kHz mono 16-bit WAV excerpt (up to ~18s = ~576 KB) as base64 for /api/mix-doctor.
 * Keeps uploads tiny on Nigerian 3G/4G while giving Gemini Audio crystal-clear musical context.
 */
export function buildCompactMixDoctorClipBase64(buffer: AudioBuffer): {
  audioBase64: string;
  chorusDropSec: number;
} {
  const { chorusDropSec, quietSampleSec } = findKeyAudioMoments(buffer);
  const srcFs = buffer.sampleRate;
  const targetFs = 16000;
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;

  const extractDownsampled = (startSec: number, durSec: number): Int16Array => {
    const startSample = Math.max(0, Math.min(ch0.length - 1, Math.floor(startSec * srcFs)));
    const availSec = Math.max(0, (ch0.length - startSample) / srcFs);
    const actualSec = Math.min(durSec, availSec);
    const outLen = Math.max(0, Math.floor(actualSec * targetFs));
    const pcm = new Int16Array(outLen);
    const ratio = srcFs / targetFs;
    for (let i = 0; i < outLen; i++) {
      const idx = Math.min(ch0.length - 1, startSample + Math.floor(i * ratio));
      const m = Math.max(-1, Math.min(1, 0.5 * (ch0[idx] + ch1[idx])));
      pcm[i] = Math.round(m * 32767);
    }
    return pcm;
  };

  const chorusPcm = extractDownsampled(chorusDropSec, 13);
  const quietPcm =
    Math.abs(quietSampleSec - chorusDropSec) >= 5
      ? extractDownsampled(quietSampleSec, 4)
      : new Int16Array(0);

  const totalSamples = chorusPcm.length + quietPcm.length;
  const dataBytes = totalSamples * 2;
  const wav = new Uint8Array(44 + dataBytes);
  const view = new DataView(wav.buffer);

  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) wav[off + i] = str.charCodeAt(i);
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, targetFs, true);
  view.setUint32(28, targetFs * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let off = 44;
  for (let i = 0; i < chorusPcm.length; i++) {
    view.setInt16(off, chorusPcm[i], true);
    off += 2;
  }
  for (let i = 0; i < quietPcm.length; i++) {
    view.setInt16(off, quietPcm[i], true);
    off += 2;
  }

  // Convert Uint8Array to base64 in safe chunks
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < wav.length; i += chunk) {
    binary += String.fromCharCode(...wav.subarray(i, i + chunk));
  }
  const audioBase64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(wav).toString('base64');

  return { audioBase64, chorusDropSec };
}

/**
 * Calls server-side /api/mix-doctor (Hybrid Gemini Audio + Deterministic Guardrails).
 * Falls back cleanly to a local deterministic result if the server endpoint is unreachable.
 */
export async function runMixDoctorAnalysis(
  buffer: AudioBuffer,
  analysis: AudioAnalysis,
  trackName: string,
  preferredGenre?: Genre
): Promise<MixDoctorResult> {
  const { audioBase64, chorusDropSec } = buildCompactMixDoctorClipBase64(buffer);

  try {
    const res = await fetch('/api/mix-doctor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trackName,
        audioBase64,
        audioMime: 'audio/wav',
        preferredGenre: preferredGenre || '',
        dspMetrics: {
          integratedLufs: analysis.integratedLufs,
          truePeakDb: analysis.truePeakDb,
          dynamicRange: analysis.dynamicRange,
          noiseFloorDb: analysis.noiseFloorDb,
          clippedSamples: analysis.clippedSamples,
          stereoCorrelation: analysis.stereoCorrelation,
          stereoWidthRatio: analysis.stereoWidthRatio,
          duration: analysis.duration,
          spectralBalance: analysis.spectralBalance,
          mixHealth: analysis.mixHealth,
          chorusDropSec,
        },
      }),
    });

    if (res.ok) {
      return (await res.json()) as MixDoctorResult;
    }
  } catch {
    // Fall through to deterministic local summary
  }

  // Local deterministic fallback (matches server schema)
  const actions: PreMasterAction[] = [];
  if (analysis.noiseFloorDb > -56) {
    actions.push({
      id: 'denoise_bedroom',
      label: 'Remove bedroom noise before mastering',
      reason: 'Audible background noise floor detected; denoising first prevents mastering from amplifying room hiss.',
    });
  }
  if (analysis.clippedSamples > 20 || analysis.truePeakDb > -0.25) {
    actions.push({
      id: 'declip_peaks',
      label: 'Repair clipped peaks and add headroom',
      reason: 'Input peaks hit digital 0 dBFS; peak recovery restores drum punch before limiting.',
    });
  }
  if (analysis.mixHealth.subBassCorrelation < 0.65) {
    actions.push({
      id: 'mono_sub_bass',
      label: 'Lock sub-bass below 135 Hz to mono',
      reason: 'Wide stereo bass cancels out on club sound systems and phone speakers.',
    });
  }
  if (Math.abs(analysis.mixHealth.lrBalanceDb) >= 0.8) {
    actions.push({
      id: 'center_lr_balance',
      label: 'Auto-center Left/Right stereo tilt',
      reason: 'One stereo channel sits noticeably louder than the other.',
    });
  }

  const score = Math.max(25, Math.min(98, analysis.mixHealth.score));
  return {
    analysisMode: 'dsp_deterministic',
    readinessScore: score,
    readinessVerdict: score >= 80 ? 'ready' : score >= 58 ? 'fix_recommended' : 'needs_mix_work',
    detectedGenre: preferredGenre || Genre.AFROBEATS,
    recommendedLoudness: LoudnessTarget.STREAMING_STANDARD,
    recommendedTone: TonePreference.BALANCED,
    chorusDropSec,
    vocalBalance: 'balanced',
    noiseSeverity: analysis.noiseFloorDb > -46 ? 'heavy' : analysis.noiseFloorDb > -56 ? 'mild' : 'none',
    preMasterActions: actions,
    artistFeedback: [
      `Measured input loudness at ${analysis.integratedLufs.toFixed(1)} LUFS and True Peak at ${analysis.truePeakDb.toFixed(1)} dBTP.`,
      actions.length > 0
        ? `Found ${actions.length} pre-master improvement${actions.length === 1 ? '' : 's'} that Afromaster can apply automatically before finalizing your master.`
        : 'Your mix headroom, bass phase, and stereo balance look healthy and ready for streaming mastering.',
    ],
    metricsSummary: {
      integratedLufs: parseFloat(analysis.integratedLufs.toFixed(1)),
      truePeakDb: parseFloat(analysis.truePeakDb.toFixed(1)),
      dynamicRange: parseFloat(analysis.dynamicRange.toFixed(1)),
      noiseFloorDb: parseFloat(analysis.noiseFloorDb.toFixed(1)),
      spotifyDeltaDb: parseFloat((-14 - analysis.integratedLufs).toFixed(1)),
      appleMusicDeltaDb: parseFloat((-16 - analysis.integratedLufs).toFixed(1)),
    },
  };
}

/**
 * Deterministic router that maps validated Mix Doctor pre-master actions safely onto MasteringSettings.
 */
export function applyMixDoctorPlanToSettings(
  base: MasteringSettings,
  plan: MixDoctorResult,
  analysis: AudioAnalysis
): MasteringSettings {
  let next = applyGenreProfile(base, plan.detectedGenre);
  next = applyMixHealthAutoFix(next, analysis);
  next = {
    ...next,
    loudnessTarget: plan.recommendedLoudness,
    tonePreference: plan.recommendedTone,
    autoGainStaging: true,
    aiSettingsApplied: true,
  };

  const actionSet = new Set(plan.preMasterActions.map((a) => a.id));
  if (actionSet.has('denoise_bedroom')) {
    const isNarrowVocal = analysis.channels === 1 || analysis.stereoWidthRatio < 0.08;
    next.restoration = {
      ...next.restoration,
      deNoise: plan.noiseSeverity === 'heavy' ? 55 : 32,
    };
    next.preMasterNoiseCleanup = {
      enabled: true,
      autoDetected: true,
      mode: isNarrowVocal ? 'vocal' : 'full-mix',
      strength: plan.noiseSeverity === 'heavy' ? 72 : 52,
      humFrequency: '50hz',
      rumbleFilter: true,
    };
  }
  if (actionSet.has('declip_peaks')) {
    next.restoration = { ...next.restoration, deClip: Math.max(next.restoration.deClip, 55) };
  }
  if (actionSet.has('mono_sub_bass')) {
    next.bassMonoFreqHz = Math.max(next.bassMonoFreqHz, 135);
  }
  if (actionSet.has('highpass_rumble')) {
    next.subsonicFilterHz = Math.max(next.subsonicFilterHz, 32);
  }
  if (actionSet.has('tame_sibilance')) {
    next.dynamicEq = {
      ...next.dynamicEq,
      deEsserAmount: Math.max(next.dynamicEq.deEsserAmount, 58),
    };
  }
  if (actionSet.has('lift_vocal_presence')) {
    next.midSideEq = {
      ...next.midSideEq,
      midPresenceGain: Math.min(3.0, Math.max(next.midSideEq.midPresenceGain, 1.5)),
    };
  }

  return next;
}
