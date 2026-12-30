/**
 * Isolates Vite module Worker creation so Jest (CommonJS) can cleanly stub it
 * while Vite bundles `workers/masteringWorker.ts` as a native ES module Worker.
 */
export function createMasteringWorker(): Worker | null {
  if (typeof Worker === 'undefined' || typeof window === 'undefined') {
    return null;
  }
  try {
    return new Worker(new URL('../workers/masteringWorker.ts', import.meta.url), {
      type: 'module',
    });
  } catch {
    return null;
  }
}

export function createStemSeparationWorker(): Worker | null {
  if (typeof Worker === 'undefined' || typeof window === 'undefined') {
    return null;
  }
  try {
    return new Worker(new URL('../workers/stemSeparationWorker.ts', import.meta.url), {
      type: 'module',
    });
  } catch {
    return null;
  }
}
