// Server-side GPU Worker Bridge for Premium 2-Credit Stem-Aware Mastering (BS-RoFormer / Demucs v4).
// When STEM_GPU_WORKER_URL is configured (e.g. Cloud Run GPU L4, Modal, or Replicate endpoint),
// dispatches stereo audio to the GPU separator and returns 4 isolated stems (vocals, drums, bass, instruments).
// When unconfigured (e.g. Starter Tier), cleanly signals { fallbackToLocal: true } so the browser
// runs our off-main-thread 4-stem DSP engine seamlessly with zero downtime.

const MAX_STEM_BODY_BYTES = 35 * 1024 * 1024; // 35 MB max WAV/base64 payload

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes = MAX_STEM_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

export function createStemMasterHandler({
  gpuWorkerUrl = '',
  gpuWorkerToken = '',
  gpuWorkerModel = 'bs-roformer-htdemucs-v4',
  fetchImpl = fetch,
} = {}) {
  const cleanUrl = String(gpuWorkerUrl || '').trim().replace(/\/+$/, '');
  const cleanModel = String(gpuWorkerModel || 'bs-roformer-htdemucs-v4').trim();

  return async function handleStemMasterRoute(req, res, pathname) {
    if (pathname === '/api/stem-master/status') {
      if (req.method !== 'GET') {
        sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
        return true;
      }
      sendJson(res, 200, {
        ok: true,
        gpuWorkerConfigured: Boolean(cleanUrl),
        model: cleanModel,
        fallbackMode: 'browser-4stem-dsp',
        creditCost: 2,
      });
      return true;
    }

    if (pathname === '/api/stem-master/separate') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
        return true;
      }

      if (!cleanUrl) {
        sendJson(res, 503, {
          ok: false,
          fallbackToLocal: true,
          message: 'Remote GPU stem worker is not configured yet; using browser 4-stem separation.',
        });
        return true;
      }

      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
          sendJson(res, 413, { ok: false, fallbackToLocal: true, error: 'Audio payload too large for remote GPU pass.' });
          return true;
        }
        sendJson(res, 400, { ok: false, error: 'Invalid JSON request body.' });
        return true;
      }

      const audioBase64 = typeof body?.audioBase64 === 'string' ? body.audioBase64.trim() : '';
      if (!audioBase64 || audioBase64.length < 64) {
        sendJson(res, 400, { ok: false, error: 'Missing audioBase64 payload.' });
        return true;
      }

      try {
        const headers = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        };
        if (gpuWorkerToken) {
          headers.Authorization = `Bearer ${gpuWorkerToken}`;
        }

        const workerRes = await fetchImpl(`${cleanUrl}/separate`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: cleanModel,
            stems: ['vocals', 'drums', 'bass', 'instruments'],
            audioBase64,
            sampleRate: Number(body.sampleRate) || 44100,
          }),
          signal: AbortSignal.timeout(90000),
        });

        if (!workerRes.ok) {
          sendJson(res, 502, {
            ok: false,
            fallbackToLocal: true,
            message: `GPU stem worker returned HTTP ${workerRes.status}. Falling back to browser 4-stem engine.`,
          });
          return true;
        }

        const data = await workerRes.json();
        const stems = data?.stems;
        if (!stems?.vocals || !stems?.drums || !stems?.bass || !stems?.instruments) {
          sendJson(res, 502, {
            ok: false,
            fallbackToLocal: true,
            message: 'GPU worker returned incomplete stems. Falling back to browser 4-stem engine.',
          });
          return true;
        }

        const engineUsed = String(data.engine || cleanModel).toLowerCase().includes('roformer')
          ? 'bs-roformer-gpu'
          : 'htdemucs-v4-gpu';

        sendJson(res, 200, {
          ok: true,
          engine: engineUsed,
          stems: {
            vocals: stems.vocals,
            drums: stems.drums,
            bass: stems.bass,
            instruments: stems.instruments,
          },
        });
        return true;
      } catch (err) {
        sendJson(res, 502, {
          ok: false,
          fallbackToLocal: true,
          message:
            err instanceof Error
              ? `GPU stem worker unreachable (${err.message}). Falling back to browser 4-stem engine.`
              : 'GPU stem worker unreachable.',
        });
        return true;
      }
    }

    return false;
  };
}
