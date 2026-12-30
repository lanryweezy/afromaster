import { AudioAnalysis, MasteringSettings, Stem } from '../types';
import { analyzeAudioBuffer, analyzeChannels } from './audioAnalysisService';
import {
  masterStereoChannelsSync,
  processStemBusChannels,
  ProcessingProgressCallback,
} from './dspCore';
import { createMasteringWorker } from './workerFactory';
import type { WorkerResponseMessage } from '../workers/masteringWorker';

export { analyzeAudioBuffer, analyzeChannels };
export type { ProcessingProgressCallback };

const DB_TO_LIN = (db: number) => Math.pow(10, db / 20);

export function createAudioBufferFromChannels(
  channels: Float32Array[],
  sampleRate: number
): AudioBuffer {
  const numCh = channels.length;
  const length = channels[0].length;

  if (typeof AudioBuffer !== 'undefined') {
    try {
      const buf = new AudioBuffer({ numberOfChannels: numCh, length, sampleRate });
      for (let ch = 0; ch < numCh; ch++) {
        buf.copyToChannel(channels[ch], ch);
      }
      return buf;
    } catch {
      // Fallback
    }
  }

  if (typeof OfflineAudioContext !== 'undefined') {
    const ctx = new OfflineAudioContext(numCh, length, sampleRate);
    const buf = ctx.createBuffer(numCh, length, sampleRate);
    for (let ch = 0; ch < numCh; ch++) {
      buf.copyToChannel(channels[ch], ch);
    }
    return buf;
  }

  return {
    sampleRate,
    length,
    duration: length / sampleRate,
    numberOfChannels: numCh,
    getChannelData: (c: number) => channels[c],
    copyFromChannel: (dest: Float32Array, c: number, start = 0) => {
      dest.set(channels[c].subarray(start, start + dest.length));
    },
    copyToChannel: (src: Float32Array, c: number, start = 0) => {
      channels[c].set(src, start);
    },
  } as unknown as AudioBuffer;
}

/**
 * Sums multi-track stems into a stereo bus with optional Stem-Specific Bus DSP
 * (Vocal De-Ess/Presence, Drum Transient Glue, Mono-Locked Bass Comp, Wide Instrument Shimmer),
 * Mute/Solo routing, and an automatic -3 dBFS headroom guard.
 */
export const sumStems = async (stems: Stem[]): Promise<AudioBuffer> => {
  const validStems = stems.filter((s) => s.audioBuffer);
  if (validStems.length === 0) throw new Error('No decoded stems to sum.');

  const anySolo = validStems.some((s) => s.solo);
  const sampleRate = validStems[0].audioBuffer!.sampleRate;
  const maxLength = Math.max(...validStems.map((s) => s.audioBuffer!.length));

  const outL = new Float32Array(maxLength);
  const outR = new Float32Array(maxLength);

  for (const stem of validStems) {
    if (stem.muted) continue;
    if (anySolo && !stem.solo) continue;

    const buf = stem.audioBuffer!;
    const gain = stem.gain;
    if (gain <= 0.0001) continue;

    let srcL = buf.getChannelData(0);
    let srcR = buf.numberOfChannels > 1 ? buf.getChannelData(1) : srcL;

    // Apply Stem-Specific Bus Processing DSP per stem role before summing
    if (stem.busProcessing?.enabled && stem.busProcessing.intensity > 0) {
      const [procL, procR] = processStemBusChannels(
        srcL,
        srcR,
        buf.sampleRate,
        stem.type,
        stem.busProcessing.intensity
      );
      srcL = procL;
      srcR = procR;
    }

    for (let i = 0; i < buf.length; i++) {
      outL[i] += srcL[i] * gain;
      outR[i] += srcR[i] * gain;
    }
  }

  let peak = 0;
  for (let i = 0; i < maxLength; i++) {
    const m = Math.max(Math.abs(outL[i]), Math.abs(outR[i]));
    if (m > peak) peak = m;
  }
  const targetHeadroom = DB_TO_LIN(-3.0);
  if (peak > targetHeadroom) {
    const scale = targetHeadroom / peak;
    for (let i = 0; i < maxLength; i++) {
      outL[i] *= scale;
      outR[i] *= scale;
    }
  }

  return createAudioBufferFromChannels([outL, outR], sampleRate);
};

function sanitizeSettingsForWorker(settings: MasteringSettings): MasteringSettings {
  const { referenceTrackFile: _f, referenceTrackBuffer: _b, ...cloneable } = settings;
  return cloneable;
}

/**
 * Runs a single mastering pass inside a dedicated Web Worker (zero main-thread jank),
 * seamlessly falling back to async main-thread execution in environments without Workers (e.g., Jest).
 */
export const processAudioWithAnalysis = async (
  audioBuffer: AudioBuffer,
  rawSettings: MasteringSettings,
  referenceAnalysis?: AudioAnalysis | null,
  stems?: Stem[],
  onProgress?: ProcessingProgressCallback
): Promise<{ buffer: AudioBuffer; analysis: AudioAnalysis; usedWorker: boolean }> => {
  onProgress?.('Preparing stereo master bus', 4);

  let inputBuffer = audioBuffer;
  if (stems && stems.length > 0) {
    onProgress?.('Summing stems with headroom guard', 8);
    inputBuffer = await sumStems(stems);
  }

  if (!inputBuffer || inputBuffer.length === 0) {
    throw new Error('Invalid or empty audio buffer.');
  }

  const sampleRate = inputBuffer.sampleRate;
  const srcL = inputBuffer.getChannelData(0);
  const srcR = inputBuffer.numberOfChannels > 1 ? inputBuffer.getChannelData(1) : srcL;

  // Attempt off-main-thread Web Worker execution with zero-copy Transferable buffers
  const worker = createMasteringWorker();
  if (worker) {
    const leftCopy = new Float32Array(srcL);
    const rightCopy = new Float32Array(srcR);
    const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const cleanSettings = sanitizeSettingsForWorker(rawSettings);

    return new Promise((resolve, reject) => {
      const cleanup = () => {
        worker.onmessage = null;
        worker.onerror = null;
        worker.terminate();
      };

      worker.onmessage = (event: MessageEvent<WorkerResponseMessage>) => {
        const msg = event.data;
        if (!msg || msg.jobId !== jobId) return;

        if (msg.type === 'progress') {
          onProgress?.(msg.stage, msg.progress);
        } else if (msg.type === 'done') {
          cleanup();
          const outBuf = createAudioBufferFromChannels([msg.left, msg.right], sampleRate);
          resolve({ buffer: outBuf, analysis: msg.analysis, usedWorker: true });
        } else if (msg.type === 'error') {
          cleanup();
          reject(new Error(msg.message));
        }
      };

      worker.onerror = () => {
        cleanup();
        // Graceful fallback to main-thread DSP if worker fails to boot
        const res = masterStereoChannelsSync(
          srcL,
          srcR,
          sampleRate,
          rawSettings,
          referenceAnalysis,
          onProgress
        );
        resolve({
          buffer: createAudioBufferFromChannels([res.left, res.right], sampleRate),
          analysis: res.analysis,
          usedWorker: false,
        });
      };

      worker.postMessage(
        {
          jobId,
          left: leftCopy,
          right: rightCopy,
          sampleRate,
          settings: cleanSettings,
          referenceAnalysis: referenceAnalysis || rawSettings.referenceTrackAnalysis || null,
        },
        [leftCopy.buffer, rightCopy.buffer]
      );
    });
  }

  // Fallback for Node/Jest or environments without Web Workers
  await new Promise((r) => setTimeout(r, 0));
  const res = masterStereoChannelsSync(
    srcL,
    srcR,
    sampleRate,
    rawSettings,
    referenceAnalysis,
    onProgress
  );
  return {
    buffer: createAudioBufferFromChannels([res.left, res.right], sampleRate),
    analysis: res.analysis,
    usedWorker: false,
  };
};

/**
 * Backward-compatible API returning just the mastered AudioBuffer.
 */
export const processAudio = async (
  audioBuffer: AudioBuffer,
  rawSettings: MasteringSettings,
  referenceAnalysis?: AudioAnalysis | null,
  stems?: Stem[],
  onProgress?: ProcessingProgressCallback
): Promise<AudioBuffer> => {
  const { buffer } = await processAudioWithAnalysis(
    audioBuffer,
    rawSettings,
    referenceAnalysis,
    stems,
    onProgress
  );
  return buffer;
};