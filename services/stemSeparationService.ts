import { Stem, StemType } from '../types';
import { analyzeChannels } from './audioAnalysisService';
import { createAudioBufferFromChannels } from './audioProcessingService';
import {
  separateStereoToFourStemsSync,
  SeparatedStemChannels,
  StemSeparationProgressCallback,
} from './stemSeparationCore';
import { createStemSeparationWorker } from './workerFactory';
import type { StemWorkerResponse } from '../workers/stemSeparationWorker';

export interface StemAcceleratorInfo {
  hasWebGPU: boolean;
  onnxModelConfigured: boolean;
  engineId: 'stft-hpss-local' | 'onnx-webgpu';
  label: string;
}

export function detectStemAccelerator(): StemAcceleratorInfo {
  const hasWebGPU =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as unknown as { gpu?: unknown }).gpu);
  const onnxUrl =
    (typeof process !== 'undefined' && process.env?.VITE_DEMUCS_ONNX_URL) || '';
  const onnxModelConfigured = Boolean(onnxUrl.trim());

  if (hasWebGPU && onnxModelConfigured) {
    return {
      hasWebGPU: true,
      onnxModelConfigured: true,
      engineId: 'onnx-webgpu',
      label: 'Demucs ONNX WebGPU',
    };
  }
  return {
    hasWebGPU,
    onnxModelConfigured: false,
    engineId: 'stft-hpss-local',
    label: hasWebGPU ? 'WebGPU-Ready STFT/HPSS Worker' : 'Local STFT/HPSS 4-Stem Worker',
  };
}

function buildStemObjects(
  channels: SeparatedStemChannels,
  sampleRate: number,
  trackName: string
): Stem[] {
  const baseName = trackName.replace(/\.[^/.]+$/, '');
  const specs: Array<{ key: keyof SeparatedStemChannels; type: StemType; label: string }> = [
    { key: 'vocals', type: 'vocals', label: 'Vocals' },
    { key: 'drums', type: 'drums', label: 'Drums & Perc' },
    { key: 'bass', type: 'bass', label: 'Bass / 808 / Log' },
    { key: 'instruments', type: 'instruments', label: 'Instruments & Pads' },
  ];

  return specs.map((spec, idx) => {
    const [chL, chR] = channels[spec.key];
    const buffer = createAudioBufferFromChannels([chL, chR], sampleRate);
    const analysis = analyzeChannels([chL, chR], sampleRate);
    return {
      id: `ai_stem_${spec.type}_${Date.now()}_${idx}`,
      name: `${baseName} (${spec.label})`,
      type: spec.type,
      audioBuffer: buffer,
      gain: 1.0,
      muted: false,
      solo: false,
      busProcessing: { enabled: false, intensity: 65 },
      analysis,
      isAiSeparated: true,
    };
  });
}

/**
 * Separates a stereo AudioBuffer into 4 phase-coherent isolated stems
 * (Vocals, Drums, Bass, Instruments) off the main thread in a dedicated Web Worker.
 */
export async function separateTrackIntoStems(
  audioBuffer: AudioBuffer,
  trackName: string,
  onProgress?: StemSeparationProgressCallback
): Promise<{ stems: Stem[]; engineId: 'stft-hpss-local' | 'onnx-webgpu'; usedWorker: boolean }> {
  const sampleRate = audioBuffer.sampleRate;
  const srcL = audioBuffer.getChannelData(0);
  const srcR = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : srcL;
  const accel = detectStemAccelerator();

  const worker = createStemSeparationWorker();
  if (worker) {
    const leftCopy = new Float32Array(srcL);
    const rightCopy = new Float32Array(srcR);
    const jobId = `stem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const separated = await new Promise<SeparatedStemChannels>((resolve, reject) => {
      const cleanup = () => {
        worker.onmessage = null;
        worker.onerror = null;
        worker.terminate();
      };

      worker.onmessage = (event: MessageEvent<StemWorkerResponse>) => {
        const msg = event.data;
        if (!msg || msg.jobId !== jobId) return;
        if (msg.type === 'progress') {
          onProgress?.(msg.stage, msg.progress);
        } else if (msg.type === 'done') {
          cleanup();
          resolve({
            vocals: [msg.vocalsL, msg.vocalsR],
            drums: [msg.drumsL, msg.drumsR],
            bass: [msg.bassL, msg.bassR],
            instruments: [msg.instrumentsL, msg.instrumentsR],
          });
        } else if (msg.type === 'error') {
          cleanup();
          reject(new Error(msg.message));
        }
      };

      worker.onerror = () => {
        cleanup();
        resolve(separateStereoToFourStemsSync(srcL, srcR, sampleRate, onProgress));
      };

      worker.postMessage(
        { jobId, left: leftCopy, right: rightCopy, sampleRate },
        [leftCopy.buffer, rightCopy.buffer]
      );
    });

    return {
      stems: buildStemObjects(separated, sampleRate, trackName),
      engineId: accel.engineId,
      usedWorker: true,
    };
  }

  await new Promise((r) => setTimeout(r, 0));
  const separated = separateStereoToFourStemsSync(srcL, srcR, sampleRate, onProgress);
  return {
    stems: buildStemObjects(separated, sampleRate, trackName),
    engineId: accel.engineId,
    usedWorker: false,
  };
}
