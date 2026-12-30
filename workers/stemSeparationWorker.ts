import { separateStereoToFourStemsSync } from '../services/stemSeparationCore';

export interface StemWorkerRequest {
  jobId: string;
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
}

export type StemWorkerResponse =
  | { type: 'progress'; jobId: string; stage: string; progress: number }
  | {
      type: 'done';
      jobId: string;
      vocalsL: Float32Array;
      vocalsR: Float32Array;
      drumsL: Float32Array;
      drumsR: Float32Array;
      bassL: Float32Array;
      bassR: Float32Array;
      instrumentsL: Float32Array;
      instrumentsR: Float32Array;
    }
  | { type: 'error'; jobId: string; message: string };

const ctx: Worker = self as unknown as Worker;

ctx.onmessage = (event: MessageEvent<StemWorkerRequest>) => {
  const { jobId, left, right, sampleRate } = event.data;

  try {
    const separated = separateStereoToFourStemsSync(left, right, sampleRate, (stage, progress) => {
      const msg: StemWorkerResponse = { type: 'progress', jobId, stage, progress };
      ctx.postMessage(msg);
    });

    const [vocalsL, vocalsR] = separated.vocals;
    const [drumsL, drumsR] = separated.drums;
    const [bassL, bassR] = separated.bass;
    const [instrumentsL, instrumentsR] = separated.instruments;

    const doneMsg: StemWorkerResponse = {
      type: 'done',
      jobId,
      vocalsL,
      vocalsR,
      drumsL,
      drumsR,
      bassL,
      bassR,
      instrumentsL,
      instrumentsR,
    };

    ctx.postMessage(doneMsg, [
      vocalsL.buffer,
      vocalsR.buffer,
      drumsL.buffer,
      drumsR.buffer,
      bassL.buffer,
      bassR.buffer,
      instrumentsL.buffer,
      instrumentsR.buffer,
    ]);
  } catch (err) {
    const errMsg: StemWorkerResponse = {
      type: 'error',
      jobId,
      message: err instanceof Error ? err.message : 'Stem separation worker failed',
    };
    ctx.postMessage(errMsg);
  }
};
