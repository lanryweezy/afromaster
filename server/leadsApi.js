import crypto from 'node:crypto';

// Captures artist emails for the Release Readiness Checklist & Distributor Preset Guide lead magnet.
// Writes server-side to Firestore `leads/{emailHash}` using Cloud Run's default GCP token so
// client Firestore security rules stay locked down (`allow read, write: if false`).

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const VALID_DISTRIBUTORS = new Set([
  'DistroKid',
  'TuneCore',
  'Audiomack',
  'UnitedMasters',
  'CD Baby',
  'Amuse',
  'Other',
]);
const VALID_SOURCES = new Set([
  'release-checklist',
  'loudness-checker',
  'mix-check',
  'bpm-key-finder',
  'remove-noise',
  'blog',
  'landing',
]);

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req, maxBytes = 16 * 1024) {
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

async function defaultGetGcpAccessToken(fetchImpl = fetch) {
  try {
    const res = await fetchImpl(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      {
        headers: { 'Metadata-Flavor': 'Google' },
        signal: AbortSignal.timeout(2000),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data.access_token || null;
  } catch {
    return null;
  }
}

async function saveLeadToFirestore({
  projectId,
  databaseId,
  lead,
  fetchImpl,
  getGcpAccessToken,
}) {
  if (!projectId) return false;
  const token = await getGcpAccessToken(fetchImpl);
  if (!token) return false;

  const docId = crypto.createHash('sha256').update(lead.email.toLowerCase()).digest('hex').slice(0, 32);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents/leads/${encodeURIComponent(docId)}`;

  const payload = {
    fields: {
      email: { stringValue: lead.email },
      artistName: { stringValue: lead.artistName },
      distributor: { stringValue: lead.distributor },
      source: { stringValue: lead.source },
      createdAt: { timestampValue: new Date().toISOString() },
    },
  };

  const res = await fetchImpl(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(4000),
  });
  return res.ok;
}

export function createLeadsApiHandler({
  firebaseProjectId = '',
  firestoreDatabaseId = '(default)',
  fetchImpl = fetch,
  getGcpAccessToken = defaultGetGcpAccessToken,
  storeLead = null,
} = {}) {
  return async function handleLeadsRoute(req, res, pathname) {
    if (pathname !== '/api/leads') return false;

    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method Not Allowed' });
      return true;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
        sendJson(res, 413, { error: 'Request too large.' });
        return true;
      }
      sendJson(res, 400, { error: 'Invalid JSON request body.' });
      return true;
    }

    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
      sendJson(res, 400, { error: 'Enter a valid email address to unlock your checklist.' });
      return true;
    }

    const artistName =
      typeof body?.artistName === 'string' ? body.artistName.trim().slice(0, 80) : '';
    const rawDistributor = typeof body?.distributor === 'string' ? body.distributor.trim() : 'DistroKid';
    const distributor = VALID_DISTRIBUTORS.has(rawDistributor) ? rawDistributor : 'Other';
    const rawSource = typeof body?.source === 'string' ? body.source.trim().toLowerCase() : 'release-checklist';
    const source = VALID_SOURCES.has(rawSource) ? rawSource : 'release-checklist';

    const lead = { email, artistName, distributor, source };

    let savedToCloud = false;
    try {
      if (typeof storeLead === 'function') {
        savedToCloud = Boolean(await storeLead(lead));
      } else {
        savedToCloud = await saveLeadToFirestore({
          projectId: firebaseProjectId,
          databaseId: firestoreDatabaseId,
          lead,
          fetchImpl,
          getGcpAccessToken,
        });
      }
    } catch {
      savedToCloud = false;
    }

    sendJson(res, 200, {
      ok: true,
      savedToCloud,
      checklistReady: true,
      message: 'Your Release Readiness Checklist and distributor preset sheet is unlocked below.',
    });
    return true;
  };
}
