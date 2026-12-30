import { AudioAnalysis, MasteringSettings } from '../types';
import { masterStereoChannelsSync } from '../services/dspCore';

export interface WorkerRequestMessage {
  jobId: string;
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  settings: MasteringSettings;
  referenceAnalysis?: AudioAnalysis | null;
}

export type WorkerResponseMessage =
  | { type: 'progress'; jobId: string; stage: string; progress: number }
  | {
      type: 'done';
      jobId: string;
      left: Float32Array;
      right: Float32Array;
      analysis: AudioAnalysis;
    }
  | { type: 'error'; jobId: string; message: string };

const ctx: Worker = self as unknown as Worker;

ctx.onmessage = (event: MessageEvent<WorkerRequestMessage>) => {
  const { jobId, left, right, sampleRate, settings, referenceAnalysis } = event.data;

  try {
    const result = masterStereoChannelsSync(
      left,
      right,
      sampleRate,
      settings,
      referenceAnalysis,
      (stage, progress) => {
        const msg: WorkerResponseMessage = { type: 'progress', jobId, stage, progress };
        ctx.postMessage(msg);
      },
      { inPlace: true }
    );

    const doneMsg: WorkerResponseMessage = {
      type: 'done',
      jobId,
      left: result.left,
      right: result.right,
      analysis: result.analysis,
    };

    // Zero-copy Transferable return
    ctx.postMessage(doneMsg, [result.left.buffer, result.right.buffer]);
  } catch (err) {
    const errMsg: WorkerResponseMessage = {
      type: 'error',
      jobId,
      message: err instanceof Error ? err.message : 'DSP worker failed',
    };
    ctx.postMessage(errMsg);
  }
};
