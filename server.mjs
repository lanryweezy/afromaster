import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');
const port = Number(process.env.PORT) || 8080;
const paystackSecretKey = (process.env.PAYSTACK_SECRET_KEY || '').trim();

// Load Firebase project/database config for server-side Firestore credit grants
let firebaseProjectId = process.env.GOOGLE_CLOUD_PROJECT || '';
let firestoreDatabaseId = '(default)';
try {
  const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (!firebaseProjectId && cfg.projectId) firebaseProjectId = cfg.projectId;
    if (cfg.firestoreDatabaseId) firestoreDatabaseId = cfg.firestoreDatabaseId;
  }
} catch {
  // Ignore config read errors
}

// Authoritative server-side credit pack pricing & tier entitlements
const PLAN_CATALOG = {
  'single-master': { credits: 2, priceNgnMinor: 500000, priceUsdMinor: 500, tier: 'free' },
  'artist-ep': { credits: 10, priceNgnMinor: 2000000, priceUsdMinor: 2000, tier: 'ep' },
  'pro-studio': { credits: 25, priceNgnMinor: 4000000, priceUsdMinor: 4000, tier: 'pro' },
  'label-desk': { credits: 60, priceNgnMinor: 7500000, priceUsdMinor: 7500, tier: 'label' },
};

const TIER_RANK = { free: 0, single: 1, ep: 2, pro: 3, label: 4 };
const processedReferences = new Set();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.xml']);

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function readRawBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function getGcpAccessToken() {
  try {
    const res = await fetch(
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

/**
 * Idempotently grants verified Paystack credits to Firestore users/{uid}
 * using the Cloud Run service account (server-side Admin authority).
 */
async function grantCreditsInFirestore({ uid, reference, planId, email, amountMinor, currency }) {
  if (!uid || !firebaseProjectId || !reference) return { synced: false };
  const plan = PLAN_CATALOG[planId];
  if (!plan) return { synced: false };

  const token = await getGcpAccessToken();
  if (!token) return { synced: false };

  const dbBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseProjectId
  )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents`;

  // 1. Idempotency lock: create payment_receipts/{reference} with exists=false precondition
  const receiptUrl = `${dbBase}/payment_receipts?documentId=${encodeURIComponent(reference)}`;
  const receiptRes = await fetch(receiptUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: {
        reference: { stringValue: reference },
        uid: { stringValue: uid },
        planId: { stringValue: planId },
        creditsAdded: { integerValue: String(plan.credits) },
        amountMinor: { integerValue: String(amountMinor) },
        currency: { stringValue: currency },
        email: { stringValue: email || '' },
        createdAt: { timestampValue: new Date().toISOString() },
      },
    }),
  });

  if (receiptRes.status === 409) {
    // Already processed idempotently
    return { synced: true, alreadyGranted: true };
  }
  if (!receiptRes.ok) {
    console.error('Firestore receipt creation failed:', receiptRes.status);
    return { synced: false };
  }

  // 2. Read current user document and atomically promote credits & plan tier
  const userUrl = `${dbBase}/users/${encodeURIComponent(uid)}`;
  const userGet = await fetch(userUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });

  let currentCredits = 0;
  let currentPlan = 'free';
  if (userGet.ok) {
    const doc = await userGet.json();
    currentCredits = Number(doc.fields?.credits?.integerValue || 0);
    currentPlan = doc.fields?.plan?.stringValue || 'free';
  }

  const nextCredits = Math.min(100000, currentCredits + plan.credits);
  const nextPlan =
    (TIER_RANK[plan.tier] || 0) > (TIER_RANK[currentPlan] || 0) ? plan.tier : currentPlan;

  const patchUrl =
    `${userUrl}?updateMask.fieldPaths=credits&updateMask.fieldPaths=plan` +
    `&updateMask.fieldPaths=subscriptionBilling&updateMask.fieldPaths=updatedAt`;

  const patchRes = await fetch(patchUrl, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      fields: {
        credits: { integerValue: String(nextCredits) },
        plan: { stringValue: nextPlan },
        subscriptionBilling: { stringValue: 'pack' },
        updatedAt: { timestampValue: new Date().toISOString() },
      },
    }),
  });

  return { synced: patchRes.ok, credits: nextCredits, plan: nextPlan };
}

async function verifyPaystackReference(reference, expectedPlanId, expectedCurrency) {
  if (!paystackSecretKey) {
    return { ok: false, unconfigured: true, message: 'Server Paystack secret key not configured.' };
  }

  const plan = PLAN_CATALOG[expectedPlanId];
  if (!plan) {
    return { ok: false, message: `Unknown credit pack: ${expectedPlanId}` };
  }

  const resp = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    {
      headers: {
        Authorization: `Bearer ${paystackSecretKey}`,
        Accept: 'application/json',
      },
    }
  );

  if (!resp.ok) {
    return { ok: false, message: `Paystack verification API returned HTTP ${resp.status}` };
  }

  const body = await resp.json();
  const tx = body?.data;
  if (!body?.status || !tx || tx.status !== 'success') {
    return { ok: false, message: 'Paystack transaction is not completed.' };
  }

  const txCurrency = (tx.currency || expectedCurrency || 'NGN').toUpperCase();
  const expectedMinor = txCurrency === 'USD' ? plan.priceUsdMinor : plan.priceNgnMinor;
  if (Number(tx.amount) < expectedMinor) {
    return { ok: false, message: 'Verified Paystack amount does not match selected credit pack.' };
  }

  return {
    ok: true,
    reference: tx.reference || reference,
    amountMinor: Number(tx.amount),
    currency: txCurrency,
    email: tx.customer?.email || '',
    uid: tx.metadata?.uid || null,
    planId: expectedPlanId,
    credits: plan.credits,
    tier: plan.tier,
  };
}

async function handleApiRoute(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, {
      ok: true,
      paystackServerConfigured: Boolean(paystackSecretKey),
    });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/paystack/verify') {
    try {
      const raw = await readRawBody(req);
      const payload = JSON.parse(raw.toString('utf8') || '{}');
      const { reference, planId, currency, uid } = payload;

      if (!reference || !planId) {
        sendJson(res, 400, { verified: false, message: 'Missing reference or planId.' });
        return true;
      }

      const result = await verifyPaystackReference(reference, planId, currency);
      if (result.unconfigured) {
        sendJson(res, 503, {
          verified: false,
          mode: 'unconfigured',
          message: result.message,
        });
        return true;
      }

      if (!result.ok) {
        sendJson(res, 400, { verified: false, message: result.message });
        return true;
      }

      const targetUid = uid || result.uid;
      let firestoreResult = { synced: false };
      if (targetUid && !processedReferences.has(result.reference)) {
        firestoreResult = await grantCreditsInFirestore({
          uid: targetUid,
          reference: result.reference,
          planId: result.planId,
          email: result.email,
          amountMinor: result.amountMinor,
          currency: result.currency,
        });
        processedReferences.add(result.reference);
      }

      sendJson(res, 200, {
        verified: true,
        reference: result.reference,
        creditsAdded: result.credits,
        tier: result.tier,
        firestoreSynced: firestoreResult.synced,
      });
      return true;
    } catch (err) {
      sendJson(res, 500, {
        verified: false,
        message: err instanceof Error ? err.message : 'Verification error',
      });
      return true;
    }
  }

  if (req.method === 'POST' && pathname === '/api/paystack/webhook') {
    if (!paystackSecretKey) {
      sendJson(res, 503, { ok: false, message: 'Webhook secret not configured.' });
      return true;
    }

    try {
      const raw = await readRawBody(req);
      const signature = String(req.headers['x-paystack-signature'] || '');
      const expectedSig = crypto
        .createHmac('sha512', paystackSecretKey)
        .update(raw)
        .digest('hex');

      const sigBuf = Buffer.from(signature, 'utf8');
      const expBuf = Buffer.from(expectedSig, 'utf8');
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        sendJson(res, 401, { ok: false, message: 'Invalid signature' });
        return true;
      }

      const event = JSON.parse(raw.toString('utf8') || '{}');
      if (event.event === 'charge.success' && event.data?.status === 'success') {
        const tx = event.data;
        const planId = tx.metadata?.plan_id;
        const uid = tx.metadata?.uid;
        if (planId && PLAN_CATALOG[planId] && uid) {
          await grantCreditsInFirestore({
            uid,
            reference: tx.reference,
            planId,
            email: tx.customer?.email || '',
            amountMinor: Number(tx.amount || 0),
            currency: (tx.currency || 'NGN').toUpperCase(),
          });
        }
      }

      sendJson(res, 200, { ok: true });
      return true;
    } catch {
      sendJson(res, 400, { ok: false });
      return true;
    }
  }

  return false;
}

const server = http.createServer(async (req, res) => {
  const rawUrl = (req.url || '/').split('?')[0];

  if (rawUrl.startsWith('/api/')) {
    const handled = await handleApiRoute(req, res, rawUrl);
    if (handled) return;
    sendJson(res, 404, { error: 'Not Found' });
    return;
  }

  let safePath;
  try {
    safePath = path.normalize(decodeURIComponent(rawUrl)).replace(/^(\.\.[/\\])+/, '');
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  let filePath = path.join(distDir, safePath === '/' ? 'index.html' : safePath);
  if (!filePath.startsWith(distDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(distDir, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = filePath.includes(`${path.sep}assets${path.sep}`)
    ? 'public, max-age=31536000, immutable'
    : 'no-cache';

  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  const shouldGzip = COMPRESSIBLE_EXTS.has(ext) && acceptEncoding.includes('gzip');

  const headers = {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  };

  if (shouldGzip) {
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(zlib.createGzip({ level: 6 })).pipe(res);
  } else {
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
  }
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Afromaster Studio listening on port ${port}`);
});
