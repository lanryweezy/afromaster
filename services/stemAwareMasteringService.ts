import { AudioAnalysis, MasteringSettings, Stem, StemType } from '../types';
import { analyzeAudioBuffer } from './audioAnalysisService';
import { sumStems } from './audioProcessingService';
import { separateTrackIntoStems } from './stemSeparationService';
import { encodeWAV } from '../utils/wavEncoder';

export type StemAwareEngineId = 'bs-roformer-gpu' | 'htdemucs-v4-gpu' | 'browser-4stem-dsp';

export interface StemAwarePreMasterResult {
  buffer: AudioBuffer;
  analysis: AudioAnalysis;
  stemEngineUsed: StemAwareEngineId;
  vocalLiftAppliedDb: number;
  stemsCount: number;
}

const DB_TO_LIN = (db: number) => Math.pow(10, db / 20);

function computeBufferRmsDb(buf?: AudioBuffer | null): number {
  if (!buf || buf.length === 0) return -60;
  const ch0 = buf.getChannelData(0);
  const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : ch0;
  const stride = Math.max(1, Math.floor(ch0.length / 40000));
  let sumSq = 0;
  let count = 0;
  for (let i = 0; i < ch0.length; i += stride) {
    const s = 0.5 * (ch0[i] + ch1[i]);
    sumSq += s * s;
    count++;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, count));
  return rms > 1e-7 ? 20 * Math.log10(rms) : -90;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/**
 * Attempts remote BS-RoFormer / Demucs v4 GPU 4-stem separation via /api/stem-master/separate
 * when a GPU worker is deployed. Returns null immediately (0 delay) when unconfigured so we fall back cleanly.
 */
async function tryRemoteGpuStemSeparation(
  audioBuffer: AudioBuffer,
  trackName: string,
  idToken?: string | null,
  onProgress?: (stage: string, pct: number) => void
): Promise<{ stems: Stem[]; engine: 'bs-roformer-gpu' | 'htdemucs-v4-gpu' } | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;
  // Keep remote transfer fast (tracks under 7 minutes)
  if (audioBuffer.duration > 420) return null;

  try {
    const statusRes = await fetch('/api/stem-master/status', {
      method: 'GET',
      signal: AbortSignal.timeout(2500),
    });
    if (!statusRes.ok) return null;
    const status = (await statusRes.json()) as { gpuWorkerConfigured?: boolean };
    if (!status.gpuWorkerConfigured) return null;

    onProgress?.('Uploading mix to BS-RoFormer / Demucs v4 GPU worker', 18);
    const wavBlob = encodeWAV(audioBuffer, 16);
    const wavBytes = new Uint8Array(await wavBlob.arrayBuffer());
    const audioBase64 = uint8ToBase64(wavBytes);

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (idToken) headers.Authorization = `Bearer ${idToken}`;

    const sepRes = await fetch('/api/stem-master/separate', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        audioBase64,
        sampleRate: audioBuffer.sampleRate,
        trackName,
      }),
    });
    if (!sepRes.ok) return null;

    const payload = (await sepRes.json()) as {
      ok?: boolean;
      engine?: 'bs-roformer-gpu' | 'htdemucs-v4-gpu';
      stems?: Record<'vocals' | 'drums' | 'bass' | 'instruments', string>;
    };
    if (!payload.ok || !payload.stems) return null;

    onProgress?.('Decoding isolated GPU stems', 68);
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    try {
      const roles: Array<{ key: 'vocals' | 'drums' | 'bass' | 'instruments'; label: string }> = [
        { key: 'vocals', label: 'Vocals' },
        { key: 'drums', label: 'Drums' },
        { key: 'bass', label: 'Bass' },
        { key: 'instruments', label: 'Instruments' },
      ];
      const stems: Stem[] = [];
      for (const role of roles) {
        const ab = base64ToArrayBuffer(payload.stems[role.key]);
        const decoded = await ctx.decodeAudioData(ab);
        stems.push({
          id: `gpu_stem_${role.key}_${Date.now()}`,
          name: `${trackName} (${role.label})`,
          type: role.key as StemType,
          audioBuffer: decoded,
          gain: 1.0,
          muted: false,
          solo: false,
          busProcessing: { enabled: true, intensity: 75 },
          isAiSeparated: true,
        });
      }
      return { stems, engine: payload.engine || 'bs-roformer-gpu' };
    } finally {
      ctx.close().catch(() => {});
    }
  } catch {
    return null;
  }
}

/**
 * Computes safe buried-vocal lift (+1.5 dB to +2.5 dB) and tailored per-stem bus processing
 * across Vocals, Drums, Bass, and Instruments before recombining for final mastering.
 */
export function calibrateStemAwareBalance(
  stems: Stem[],
  settings: MasteringSettings
): { rebalancedStems: Stem[]; vocalLiftAppliedDb: number } {
  const vocalStem = stems.find((s) => s.type === 'vocals');
  const beatStems = stems.filter((s) => s.type !== 'vocals');

  const vocalRmsDb = computeBufferRmsDb(vocalStem?.audioBuffer);
  const beatRmsDb =
    beatStems.length > 0
      ? Math.max(...beatStems.map((s) => computeBufferRmsDb(s.audioBuffer)))
      : -24;

  // Determine how buried the lead vocal is relative to drums/bass/instruments
  const requestedLift = settings.stemAwareOptions?.vocalLiftDb ?? 2.0;
  let targetVocalLiftDb = requestedLift;
  const deficitDb = beatRmsDb - vocalRmsDb;
  if (deficitDb >= 5.0) {
    targetVocalLiftDb = 2.5;
  } else if (deficitDb >= 2.0) {
    targetVocalLiftDb = 2.1;
  } else {
    targetVocalLiftDb = Math.max(1.5, Math.min(2.5, requestedLift));
  }
  const vocalLiftAppliedDb = parseFloat(Math.max(1.5, Math.min(2.5, targetVocalLiftDb)).toFixed(1));
  const drumTighten = Math.max(40, Math.min(100, settings.stemAwareOptions?.logDrumTighten ?? 76));

  const rebalancedStems = stems.map((stem) => {
    switch (stem.type) {
      case 'vocals':
        return {
          ...stem,
          gain: DB_TO_LIN(vocalLiftAppliedDb),
          busProcessing: { enabled: true, intensity: 74 },
        };
      case 'drums':
        return {
          ...stem,
          gain: DB_TO_LIN(0.4), // Keep punchy kick/snare forward without burying lifted vocals
          busProcessing: { enabled: true, intensity: drumTighten },
        };
      case 'bass':
        return {
          ...stem,
          gain: DB_TO_LIN(0.2), // Tight mono-locked log-drum / 808 foundation
          busProcessing: { enabled: true, intensity: Math.min(92, drumTighten + 6) },
        };
      case 'instruments':
      case 'other':
      default:
        return {
          ...stem,
          gain: DB_TO_LIN(-0.6), // Gentle pocket drop lets lifted vocals & log drums breathe
          busProcessing: { enabled: true, intensity: 68 },
        };
    }
  });

  return { rebalancedStems, vocalLiftAppliedDb };
}

/**
 * Runs the Premium 2-Credit Stem-Aware Pre-Master Pass:
 * 1. Splits stereo mix into Vocals, Drums, Bass, and Instruments (GPU BS-RoFormer/Demucs v4 or local 4-stem worker)
 * 2. Lifts buried vocals (+1.5 to +2.5 dB), tightens Afrobeats kicks & Amapiano log drums, locks sub-bass mono
 * 3. Carves vocal clarity pocket in instruments and recombines cleanly into a headroom-safe stereo bus for mastering
 */
export async function runStemAwarePreMasterPass(
  audioBuffer: AudioBuffer,
  trackName: string,
  settings: MasteringSettings,
  idToken?: string | null,
  onProgress?: (stage: string, pct: number) => void
): Promise<StemAwarePreMasterResult> {
  let stems: Stem[];
  let stemEngineUsed: StemAwareEngineId = 'browser-4stem-dsp';

  const preference = settings.stemAwareOptions?.enginePreference || 'auto';
  const gpuResult =
    preference !== 'local'
      ? await tryRemoteGpuStemSeparation(audioBuffer, trackName, idToken, onProgress)
      : null;

  if (gpuResult) {
    stems = gpuResult.stems;
    stemEngineUsed = gpuResult.engine;
  } else {
    onProgress?.('Splitting Vocals, Drums, Bass & Instruments', 20);
    const localResult = await separateTrackIntoStems(audioBuffer, trackName, (stage, pct) => {
      onProgress?.(stage, 20 + Math.round(pct * 0.55));
    });
    stems = localResult.stems;
    stemEngineUsed = 'browser-4stem-dsp';
  }

  onProgress?.('Lifting vocals & tightening log drums per stem', 80);
  const { rebalancedStems, vocalLiftAppliedDb } = calibrateStemAwareBalance(stems, settings);

  onProgress?.('Recombining balanced 4-stem stereo bus', 92);
  const recombined = await sumStems(rebalancedStems);
  const analysis = analyzeAudioBuffer(recombined);
  onProgress?.('Stem-aware rebalance complete', 100);

  return {
    buffer: recombined,
    analysis,
    stemEngineUsed,
    vocalLiftAppliedDb,
    stemsCount: rebalancedStems.length,
  };
}
