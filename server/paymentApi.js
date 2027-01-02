import crypto from 'node:crypto';

// Authoritative server-side credit pack pricing & tier entitlements (minor units: kobo / cents)
export const PLAN_CATALOG = {
  'single-master': { credits: 2, priceNgnMinor: 500000, priceUsdMinor: 500, tier: 'free' },
  'artist-ep': { credits: 10, priceNgnMinor: 2000000, priceUsdMinor: 2000, tier: 'ep' },
  'pro-studio': { credits: 25, priceNgnMinor: 4000000, priceUsdMinor: 4000, tier: 'pro' },
  'label-desk': { credits: 60, priceNgnMinor: 7500000, priceUsdMinor: 7500, tier: 'label' },
};

export const SUPPORTED_CURRENCIES = new Set(['NGN', 'USD']);
export const TIER_RANK = { free: 0, single: 1, ep: 2, pro: 3, label: 4 };

export const PRO_FEATURE_CATALOG = {
  ai_stem_separation: { minTier: 'pro', creditCost: 2 },
  smart_reference_match: { minTier: 'pro', creditCost: 1 },
  curated_reference_library: { minTier: 'pro', creditCost: 1 },
  stem_bus_processing: { minTier: 'pro', creditCost: 2 },
  album_sequencer: { minTier: 'ep', creditCost: 2 },
};

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const MAX_CREDITS = 100000;
const MAX_UNLOCKED_EXPORTS = 500;

function base64UrlToBuffer(str) {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

function parseMaxAgeSeconds(cacheControl) {
  const match = String(cacheControl || '').match(/max-age=(\d+)/i);
  return match ? Math.max(60, Number(match[1])) : 3600;
}

export function validatePlanPayment({ planId, amountMinor, currency, expectedCurrency }) {
  const plan = planId ? PLAN_CATALOG[planId] : null;
  if (!plan) {
    return { ok: false, message: `Unknown credit pack: ${String(planId || '')}` };
  }

  const normalizedCurrency = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  if (!SUPPORTED_CURRENCIES.has(normalizedCurrency)) {
    return {
      ok: false,
      message: `Unsupported or missing payment currency: ${normalizedCurrency || 'none'}`,
    };
  }

  if (expectedCurrency !== undefined && expectedCurrency !== null && expectedCurrency !== '') {
    const normalizedExpected = String(expectedCurrency).trim().toUpperCase();
    if (!SUPPORTED_CURRENCIES.has(normalizedExpected)) {
      return { ok: false, message: `Unsupported requested currency: ${normalizedExpected}` };
    }
    if (normalizedCurrency !== normalizedExpected) {
      return {
        ok: false,
        message: `Currency mismatch: expected ${normalizedExpected}, got ${normalizedCurrency}`,
      };
    }
  }

  const parsedAmount = Number(amountMinor);
  const expectedMinor = normalizedCurrency === 'USD' ? plan.priceUsdMinor : plan.priceNgnMinor;
  if (!Number.isInteger(parsedAmount) || parsedAmount < expectedMinor) {
    return {
      ok: false,
      message: `Paid amount (${parsedAmount}) is below required amount (${expectedMinor}) for ${planId} in ${normalizedCurrency}.`,
    };
  }

  return {
    ok: true,
    plan,
    planId,
    currency: normalizedCurrency,
    amountMinor: parsedAmount,
    expectedMinor,
  };
}

export function extractBearerToken(authHeader) {
  if (typeof authHeader !== 'string') return null;
  const match = authHeader.trim().match(/^Bearer\s+([^\s]+)$/i);
  return match ? match[1] : null;
}

export async function verifyFirebaseIdToken(
  idToken,
  { projectId, fetchImpl = fetch, nowSec = Math.floor(Date.now() / 1000), certCache = null } = {}
) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing Firebase ID token.');
  }
  if (!projectId) {
    throw new Error('Firebase project ID is not configured on the server.');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }

  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlToBuffer(parts[0]).toString('utf8'));
    payload = JSON.parse(base64UrlToBuffer(parts[1]).toString('utf8'));
  } catch {
    throw new Error('Unable to decode Firebase ID token.');
  }

  if (header?.alg !== 'RS256' || typeof header?.kid !== 'string' || !header.kid) {
    throw new Error('Invalid Firebase ID token header.');
  }

  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  if (payload?.aud !== projectId) {
    throw new Error('Firebase ID token audience mismatch.');
  }
  if (payload?.iss !== expectedIssuer) {
    throw new Error('Firebase ID token issuer mismatch.');
  }
  if (typeof payload?.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
    throw new Error('Firebase ID token missing valid subject uid.');
  }
  if (typeof payload?.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase ID token has expired.');
  }
  if (typeof payload?.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Firebase ID token issued-at timestamp is invalid.');
  }
  if (typeof payload?.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    throw new Error('Firebase ID token auth_time is invalid.');
  }

  let certs = certCache?.certs || null;
  if (!certs || (certCache && nowSec >= certCache.expiresAt) || !certs[header.kid]) {
    const certRes = await fetchImpl(FIREBASE_CERTS_URL, {
      headers: { Accept: 'application/json' },
    });
    if (!certRes.ok) {
      throw new Error(`Failed to fetch Firebase public keys (HTTP ${certRes.status}).`);
    }
    certs = await certRes.json();
    if (certCache) {
      const maxAge = parseMaxAgeSeconds(certRes.headers?.get?.('cache-control'));
      certCache.certs = certs;
      certCache.expiresAt = nowSec + maxAge;
    }
  }

  const pem = certs?.[header.kid];
  if (!pem) {
    throw new Error('Unknown Firebase ID token signing key.');
  }

  const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
  const signature = base64UrlToBuffer(parts[2]);
  const validSig = crypto.verify('RSA-SHA256', signingInput, pem, signature);
  if (!validSig) {
    throw new Error('Invalid Firebase ID token signature.');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
    name: typeof payload.name === 'string' ? payload.name : '',
  };
}

function readStringArrayField(field) {
  const values = field?.arrayValue?.values;
  if (!Array.isArray(values)) return [];
  return values
    .map((v) => v?.stringValue)
    .filter((v) => typeof v === 'string' && v.length > 0);
}

function toFirestoreStringArray(items) {
  return {
    arrayValue: {
      values: items.map((s) => ({ stringValue: String(s) })),
    },
  };
}

function parseUserEntitlements(doc, uid) {
  const f = doc?.fields || {};
  const credits = Math.max(0, Math.floor(Number(f.credits?.integerValue ?? f.credits?.doubleValue ?? 0)));
  const rawPlan = f.plan?.stringValue || 'free';
  const plan = TIER_RANK[rawPlan] !== undefined ? rawPlan : 'free';
  const unlockedProFeatures = Array.from(
    new Set(readStringArrayField(f.unlockedProFeatures).filter((id) => Boolean(PRO_FEATURE_CATALOG[id])))
  );
  const unlockedExports = Array.from(new Set(readStringArrayField(f.unlockedExports)));
  const subscriptionBilling =
    f.subscriptionBilling?.stringValue === 'monthly' ? 'monthly' : 'pack';
  const subscriptionRenewsAt = f.subscriptionRenewsAt?.stringValue || undefined;

  return {
    uid,
    credits,
    plan,
    unlockedProFeatures,
    unlockedExports,
    subscriptionBilling,
    subscriptionRenewsAt,
  };
}

function firestoreDocBase(projectId, databaseId) {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents`;
}

function firestoreDocResourceName(projectId, databaseId, relativePath) {
  return `projects/${projectId}/databases/${databaseId}/documents/${relativePath}`;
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

async function rollbackTransaction(dbBase, token, transaction, fetchImpl) {
  if (!transaction) return;
  try {
    await fetchImpl(`${dbBase}:rollback`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ transaction }),
    });
  } catch {
    // Best-effort rollback
  }
}

async function beginAndBatchGet({
  projectId,
  databaseId,
  token,
  docNames,
  fetchImpl,
}) {
  const dbBase = firestoreDocBase(projectId, databaseId);
  const beginRes = await fetchImpl(`${dbBase}:beginTransaction`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ options: { readWrite: {} } }),
  });

  if (!beginRes.ok) {
    throw new Error(`Firestore beginTransaction failed (HTTP ${beginRes.status}).`);
  }
  const beginBody = await beginRes.json();
  const transaction = beginBody?.transaction;
  if (!transaction) {
    throw new Error('Firestore beginTransaction returned no transaction token.');
  }

  const batchRes = await fetchImpl(`${dbBase}:batchGet`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      documents: docNames,
      transaction,
    }),
  });

  if (!batchRes.ok) {
    await rollbackTransaction(dbBase, token, transaction, fetchImpl);
    throw new Error(`Firestore batchGet failed (HTTP ${batchRes.status}).`);
  }

  const rows = await batchRes.json();
  const foundMap = new Map();
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (row?.found?.name) {
        foundMap.set(row.found.name, row.found);
      }
    }
  }

  return { dbBase, transaction, foundMap };
}

/**
 * Atomically creates payment_receipts/{reference} AND increments users/{uid} credits/plan
 * in a SINGLE Firestore transaction. Throws on any failure so callers return non-200.
 */
export async function grantCreditsInTransaction({
  uid,
  reference,
  planId,
  email,
  name,
  amountMinor,
  currency,
  projectId,
  databaseId,
  getAccessToken,
  fetchImpl = fetch,
}) {
  const validation = validatePlanPayment({ planId, amountMinor, currency });
  if (!validation.ok) {
    throw new Error(validation.message);
  }
  if (!uid || !reference || !projectId) {
    throw new Error('Missing uid, reference, or Firebase project configuration.');
  }

  const token = await getAccessToken();
  if (!token) {
    throw new Error('Firestore admin credentials are unavailable.');
  }

  const receiptDocName = firestoreDocResourceName(projectId, databaseId, `payment_receipts/${reference}`);
  const userDocName = firestoreDocResourceName(projectId, databaseId, `users/${uid}`);

  const { dbBase, transaction, foundMap } = await beginAndBatchGet({
    projectId,
    databaseId,
    token,
    docNames: [receiptDocName, userDocName],
    fetchImpl,
  });

  const existingReceipt = foundMap.get(receiptDocName);
  const existingUserDoc = foundMap.get(userDocName);

  if (existingReceipt) {
    await rollbackTransaction(dbBase, token, transaction, fetchImpl);
    return {
      ok: true,
      alreadyGranted: true,
      entitlements: parseUserEntitlements(existingUserDoc, uid),
    };
  }

  const current = parseUserEntitlements(existingUserDoc, uid);
  const nextCredits = Math.min(MAX_CREDITS, current.credits + validation.plan.credits);
  const nextPlan =
    (TIER_RANK[validation.plan.tier] || 0) > (TIER_RANK[current.plan] || 0)
      ? validation.plan.tier
      : current.plan;
  const nowIso = new Date().toISOString();

  const receiptWrite = {
    currentDocument: { exists: false },
    update: {
      name: receiptDocName,
      fields: {
        reference: { stringValue: reference },
        uid: { stringValue: uid },
        planId: { stringValue: planId },
        creditsAdded: { integerValue: String(validation.plan.credits) },
        amountMinor: { integerValue: String(validation.amountMinor) },
        currency: { stringValue: validation.currency },
        email: { stringValue: email || '' },
        createdAt: { timestampValue: nowIso },
      },
    },
  };

  const userWrite = existingUserDoc
    ? {
        updateMask: {
          fieldPaths: ['credits', 'plan', 'subscriptionBilling', 'updatedAt'],
        },
        update: {
          name: userDocName,
          fields: {
            credits: { integerValue: String(nextCredits) },
            plan: { stringValue: nextPlan },
            subscriptionBilling: { stringValue: 'pack' },
            updatedAt: { timestampValue: nowIso },
          },
        },
      }
    : {
        currentDocument: { exists: false },
        update: {
          name: userDocName,
          fields: {
            uid: { stringValue: uid },
            email: { stringValue: email || '' },
            name: { stringValue: (name || (email ? email.split('@')[0] : '') || 'Studio Artist').slice(0, 100) },
            credits: { integerValue: String(nextCredits) },
            plan: { stringValue: nextPlan },
            subscriptionBilling: { stringValue: 'pack' },
            subscriptionRenewsAt: { nullValue: null },
            unlockedProFeatures: toFirestoreStringArray([]),
            unlockedExports: toFirestoreStringArray([]),
            updatedAt: { timestampValue: nowIso },
          },
        },
      };

  const commitRes = await fetchImpl(`${dbBase}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      transaction,
      writes: [receiptWrite, userWrite],
    }),
  });

  if (!commitRes.ok) {
    await rollbackTransaction(dbBase, token, transaction, fetchImpl);
    throw new Error(`Firestore transaction commit failed (HTTP ${commitRes.status}).`);
  }

  return {
    ok: true,
    alreadyGranted: false,
    entitlements: {
      ...current,
      credits: nextCredits,
      plan: nextPlan,
      subscriptionBilling: 'pack',
    },
  };
}

export async function getUserEntitlementsFromFirestore({
  uid,
  projectId,
  databaseId,
  getAccessToken,
  fetchImpl = fetch,
}) {
  if (!uid || !projectId) {
    throw new Error('Missing uid or Firebase project configuration.');
  }
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Firestore admin credentials are unavailable.');
  }
  const dbBase = firestoreDocBase(projectId, databaseId);
  const res = await fetchImpl(`${dbBase}/users/${encodeURIComponent(uid)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) {
    return parseUserEntitlements(null, uid);
  }
  if (!res.ok) {
    throw new Error(`Failed to read user entitlements from Firestore (HTTP ${res.status}).`);
  }
  const doc = await res.json();
  return parseUserEntitlements(doc, uid);
}

export async function consumeExportInTransaction({
  uid,
  exportKey,
  trackCount,
  masteringTier = 'standard',
  projectId,
  databaseId,
  getAccessToken,
  fetchImpl = fetch,
}) {
  const cleanKey = typeof exportKey === 'string' ? exportKey.trim().slice(0, 200) : '';
  const tracks = Math.max(1, Math.min(100, Math.floor(Number(trackCount) || 1)));
  const creditsPerTrack = masteringTier === 'stem-aware' ? 2 : 1;
  const cost = tracks * creditsPerTrack;
  if (!cleanKey) {
    return { ok: false, status: 400, message: 'Missing exportKey.' };
  }

  const token = await getAccessToken();
  if (!token) {
    throw new Error('Firestore admin credentials are unavailable.');
  }

  const userDocName = firestoreDocResourceName(projectId, databaseId, `users/${uid}`);
  const { dbBase, transaction, foundMap } = await beginAndBatchGet({
    projectId,
    databaseId,
    token,
    docNames: [userDocName],
    fetchImpl,
  });

  const existingUserDoc = foundMap.get(userDocName);
  const current = parseUserEntitlements(existingUserDoc, uid);

  if (current.unlockedExports.includes(cleanKey)) {
    await rollbackTransaction(dbBase, token, transaction, fetchImpl);
    return { ok: true, alreadyUnlocked: true, entitlements: current };
  }

  if (current.credits < cost) {
    await rollbackTransaction(dbBase, token, transaction, fetchImpl);
    return {
      ok: false,
      status: 402,
      message: `Insufficient credits. Need ${cost}, have ${current.credits}.`,
      entitlements: current,
    };
  }

  const nextCredits = current.credits - cost;
  const nextExports = [...current.unlockedExports, cleanKey].slice(-MAX_UNLOCKED_EXPORTS);
  const nowIso = new Date().toISOString();

  const commitRes = await fetchImpl(`${dbBase}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      transaction,
      writes: [
        {
          updateMask: { fieldPaths: ['credits', 'unlockedExports', 'updatedAt'] },
          update: {
            name: userDocName,
            fields: {
              credits: { integerValue: String(nextCredits) },
              unlockedExports: toFirestoreStringArray(nextExports),
              updatedAt: { timestampValue: nowIso },
            },
          },
        },
      ],
    }),
  });

  if (!commitRes.ok) {
    await rollbackTransaction(dbBase, token, transaction, fetchImpl);
    throw new Error(`Firestore export credit deduction failed (HTTP ${commitRes.status}).`);
  }

  return {
    ok: true,
    alreadyUnlocked: false,
    entitlements: {
      ...current,
      credits: nextCredits,
      unlockedExports: nextExports,
    },
  };
}

export async function unlockFeatureInTransaction({
  uid,
  featureId,
  projectId,
  databaseId,
  getAccessToken,
  fetchImpl = fetch,
}) {
  const feature = featureId ? PRO_FEATURE_CATALOG[featureId] : null;
  if (!feature) {
    return { ok: false, status: 400, message: `Unknown Pro feature: ${String(featureId || '')}` };
  }

  const token = await getAccessToken();
  if (!token) {
    throw new Error('Firestore admin credentials are unavailable.');
  }

  const userDocName = firestoreDocResourceName(projectId, databaseId, `users/${uid}`);
  const { dbBase, transaction, foundMap } = await beginAndBatchGet({
    projectId,
    databaseId,
    token,
    docNames: [userDocName],
    fetchImpl,
  });

  const existingUserDoc = foundMap.get(userDocName);
  const current = parseUserEntitlements(existingUserDoc, uid);

  const tierAllows = (TIER_RANK[current.plan] || 0) >= (TIER_RANK[feature.minTier] || 0);
  if (tierAllows || current.unlockedProFeatures.includes(featureId)) {
    await rollbackTransaction(dbBase, token, transaction, fetchImpl);
    return { ok: true, alreadyUnlocked: true, entitlements: current };
  }

  if (current.credits < feature.creditCost) {
    await rollbackTransaction(dbBase, token, transaction, fetchImpl);
    return {
      ok: false,
      status: 402,
      message: `Insufficient credits to unlock ${featureId}. Need ${feature.creditCost}, have ${current.credits}.`,
      entitlements: current,
    };
  }

  const nextCredits = current.credits - feature.creditCost;
  const nextFeatures = [...current.unlockedProFeatures, featureId];
  const nowIso = new Date().toISOString();

  const commitRes = await fetchImpl(`${dbBase}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      transaction,
      writes: [
        {
          updateMask: { fieldPaths: ['credits', 'unlockedProFeatures', 'updatedAt'] },
          update: {
            name: userDocName,
            fields: {
              credits: { integerValue: String(nextCredits) },
              unlockedProFeatures: toFirestoreStringArray(nextFeatures),
              updatedAt: { timestampValue: nowIso },
            },
          },
        },
      ],
    }),
  });

  if (!commitRes.ok) {
    await rollbackTransaction(dbBase, token, transaction, fetchImpl);
    throw new Error(`Firestore feature unlock transaction failed (HTTP ${commitRes.status}).`);
  }

  return {
    ok: true,
    alreadyUnlocked: false,
    entitlements: {
      ...current,
      credits: nextCredits,
      unlockedProFeatures: nextFeatures,
    },
  };
}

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

export function createApiHandler({
  paystackSecretKey = '',
  firebaseProjectId = '',
  firestoreDatabaseId = '(default)',
  fetchImpl = fetch,
  getAccessToken = () => defaultGetGcpAccessToken(fetchImpl),
  verifyIdToken = null,
} = {}) {
  const certCache = { certs: null, expiresAt: 0 };

  const authenticateRequest = async (req) => {
    const token = extractBearerToken(req.headers?.authorization);
    if (!token) {
      return { ok: false, status: 401, message: 'Authentication required. Missing Bearer ID token.' };
    }
    try {
      const identity = verifyIdToken
        ? await verifyIdToken(token)
        : await verifyFirebaseIdToken(token, {
            projectId: firebaseProjectId,
            fetchImpl,
            certCache,
          });
      if (!identity?.uid) {
        return { ok: false, status: 401, message: 'Invalid Firebase ID token.' };
      }
      return { ok: true, identity };
    } catch (err) {
      return {
        ok: false,
        status: 401,
        message: err instanceof Error ? err.message : 'Invalid Firebase ID token.',
      };
    }
  };

  return async function handleApiRoute(req, res, pathname) {
    if (req.method === 'GET' && pathname === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        paystackServerConfigured: Boolean(paystackSecretKey),
      });
      return true;
    }

    if (req.method === 'GET' && pathname === '/api/entitlements') {
      const auth = await authenticateRequest(req);
      if (!auth.ok) {
        sendJson(res, auth.status, { ok: false, message: auth.message });
        return true;
      }
      try {
        const entitlements = await getUserEntitlementsFromFirestore({
          uid: auth.identity.uid,
          projectId: firebaseProjectId,
          databaseId: firestoreDatabaseId,
          getAccessToken,
          fetchImpl,
        });
        sendJson(res, 200, { ok: true, entitlements });
      } catch (err) {
        sendJson(res, 502, {
          ok: false,
          message: err instanceof Error ? err.message : 'Failed to load entitlements.',
        });
      }
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/entitlements/consume-export') {
      const auth = await authenticateRequest(req);
      if (!auth.ok) {
        sendJson(res, auth.status, { ok: false, message: auth.message });
        return true;
      }
      try {
        const raw = await readRawBody(req);
        const payload = JSON.parse(raw.toString('utf8') || '{}');
        const result = await consumeExportInTransaction({
          uid: auth.identity.uid,
          exportKey: payload.exportKey,
          trackCount: payload.trackCount,
          masteringTier: payload.masteringTier === 'stem-aware' ? 'stem-aware' : 'standard',
          projectId: firebaseProjectId,
          databaseId: firestoreDatabaseId,
          getAccessToken,
          fetchImpl,
        });
        if (!result.ok) {
          sendJson(res, result.status || 400, {
            ok: false,
            message: result.message,
            entitlements: result.entitlements,
          });
          return true;
        }
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 502, {
          ok: false,
          message: err instanceof Error ? err.message : 'Failed to consume export credit.',
        });
      }
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/entitlements/unlock-feature') {
      const auth = await authenticateRequest(req);
      if (!auth.ok) {
        sendJson(res, auth.status, { ok: false, message: auth.message });
        return true;
      }
      try {
        const raw = await readRawBody(req);
        const payload = JSON.parse(raw.toString('utf8') || '{}');
        const result = await unlockFeatureInTransaction({
          uid: auth.identity.uid,
          featureId: payload.featureId,
          projectId: firebaseProjectId,
          databaseId: firestoreDatabaseId,
          getAccessToken,
          fetchImpl,
        });
        if (!result.ok) {
          sendJson(res, result.status || 400, {
            ok: false,
            message: result.message,
            entitlements: result.entitlements,
          });
          return true;
        }
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 502, {
          ok: false,
          message: err instanceof Error ? err.message : 'Failed to unlock feature.',
        });
      }
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/paystack/verify') {
      // Requirement 4: Require valid Firebase ID token and derive uid strictly from it
      const auth = await authenticateRequest(req);
      if (!auth.ok) {
        sendJson(res, auth.status, { verified: false, message: auth.message });
        return true;
      }

      if (!paystackSecretKey) {
        sendJson(res, 503, {
          verified: false,
          mode: 'unconfigured',
          message: 'Server Paystack secret key not configured.',
        });
        return true;
      }

      let payload;
      try {
        const raw = await readRawBody(req);
        payload = JSON.parse(raw.toString('utf8') || '{}');
      } catch {
        sendJson(res, 400, { verified: false, message: 'Invalid JSON request body.' });
        return true;
      }

      const { reference, planId, currency } = payload;
      if (!reference || typeof reference !== 'string' || !planId || !PLAN_CATALOG[planId]) {
        sendJson(res, 400, { verified: false, message: 'Missing or invalid reference or planId.' });
        return true;
      }

      let paystackBody;
      try {
        const resp = await fetchImpl(
          `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
          {
            headers: {
              Authorization: `Bearer ${paystackSecretKey}`,
              Accept: 'application/json',
            },
          }
        );
        if (!resp.ok) {
          sendJson(res, 502, {
            verified: false,
            message: `Paystack verification API returned HTTP ${resp.status}.`,
          });
          return true;
        }
        paystackBody = await resp.json();
      } catch (err) {
        sendJson(res, 502, {
          verified: false,
          message: err instanceof Error ? err.message : 'Unable to reach Paystack verification API.',
        });
        return true;
      }

      const tx = paystackBody?.data;
      if (!paystackBody?.status || !tx || tx.status !== 'success') {
        sendJson(res, 400, { verified: false, message: 'Paystack transaction is not completed.' });
        return true;
      }

      // If transaction metadata binds a uid, it must match the verified Firebase token uid
      const metadataUid = tx.metadata?.uid;
      if (metadataUid && metadataUid !== auth.identity.uid) {
        sendJson(res, 403, {
          verified: false,
          message: 'Payment reference belongs to a different account.',
        });
        return true;
      }

      // If Paystack metadata specifies plan_id, enforce consistency with requested planId
      const metadataPlanId = tx.metadata?.plan_id;
      if (metadataPlanId && metadataPlanId !== planId) {
        sendJson(res, 400, {
          verified: false,
          message: 'Verified Paystack plan metadata does not match requested credit pack.',
        });
        return true;
      }

      // Requirement 1: Strictly validate paid amount and currency against PLAN_CATALOG
      const paymentCheck = validatePlanPayment({
        planId,
        amountMinor: tx.amount,
        currency: tx.currency,
        expectedCurrency: currency,
      });
      if (!paymentCheck.ok) {
        sendJson(res, 400, { verified: false, message: paymentCheck.message });
        return true;
      }

      // Requirement 3: Create receipt and add credits atomically in ONE Firestore transaction; fail non-200 on error
      try {
        const txResult = await grantCreditsInTransaction({
          uid: auth.identity.uid,
          reference: tx.reference || reference,
          planId: paymentCheck.planId,
          email: tx.customer?.email || auth.identity.email,
          name: auth.identity.name,
          amountMinor: paymentCheck.amountMinor,
          currency: paymentCheck.currency,
          projectId: firebaseProjectId,
          databaseId: firestoreDatabaseId,
          getAccessToken,
          fetchImpl,
        });

        sendJson(res, 200, {
          verified: true,
          reference: tx.reference || reference,
          creditsAdded: paymentCheck.plan.credits,
          tier: paymentCheck.plan.tier,
          alreadyGranted: Boolean(txResult.alreadyGranted),
          firestoreSynced: true,
          entitlements: txResult.entitlements,
        });
        return true;
      } catch (err) {
        sendJson(res, 502, {
          verified: false,
          firestoreSynced: false,
          message: err instanceof Error ? err.message : 'Failed to commit credit transaction.',
        });
        return true;
      }
    }

    if (req.method === 'POST' && pathname === '/api/paystack/webhook') {
      if (!paystackSecretKey) {
        sendJson(res, 503, { ok: false, message: 'Webhook secret not configured.' });
        return true;
      }

      let raw;
      try {
        raw = await readRawBody(req);
      } catch {
        sendJson(res, 400, { ok: false, message: 'Unable to read request body.' });
        return true;
      }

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

      let event;
      try {
        event = JSON.parse(raw.toString('utf8') || '{}');
      } catch {
        sendJson(res, 400, { ok: false, message: 'Invalid JSON webhook payload.' });
        return true;
      }

      if (event.event === 'charge.success' && event.data?.status === 'success') {
        const tx = event.data;
        const planId = tx.metadata?.plan_id;
        const uid = tx.metadata?.uid;
        const reference = tx.reference;

        if (!reference || !uid || !planId) {
          sendJson(res, 400, {
            ok: false,
            message: 'Webhook charge.success missing required reference, uid, or plan_id.',
          });
          return true;
        }

        // Requirement 1: Strictly validate paid amount and currency against PLAN_CATALOG
        const paymentCheck = validatePlanPayment({
          planId,
          amountMinor: tx.amount,
          currency: tx.currency,
        });
        if (!paymentCheck.ok) {
          sendJson(res, 400, { ok: false, message: paymentCheck.message });
          return true;
        }

        // Requirement 3: Atomic Firestore transaction; return non-200 if it fails
        try {
          const txResult = await grantCreditsInTransaction({
            uid,
            reference,
            planId: paymentCheck.planId,
            email: tx.customer?.email || '',
            amountMinor: paymentCheck.amountMinor,
            currency: paymentCheck.currency,
            projectId: firebaseProjectId,
            databaseId: firestoreDatabaseId,
            getAccessToken,
            fetchImpl,
          });
          sendJson(res, 200, { ok: true, alreadyGranted: Boolean(txResult.alreadyGranted) });
          return true;
        } catch (err) {
          sendJson(res, 502, {
            ok: false,
            message: err instanceof Error ? err.message : 'Failed to commit credit transaction.',
          });
          return true;
        }
      }

      sendJson(res, 200, { ok: true, ignored: true });
      return true;
    }

    return false;
  };
}
