/** @jest-environment node */
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  PLAN_CATALOG,
  createApiHandler,
  validatePlanPayment,
} from '../server/paymentApi.js';

const PROJECT_ID = 'test-afromaster-proj';
const DB_ID = 'afromaster-db';
const PAYSTACK_SECRET = 'sk_test_unit_secret_987654321';

// Generate a real ephemeral RSA-2048 keypair to test genuine RS256 Firebase ID token verification
const { publicKey: TEST_PUB_PEM, privateKey: TEST_PRIV_KEY } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

function b64url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function signFirebaseJwt(
  claims: Record<string, unknown>,
  { kid = 'key-1', privKey = TEST_PRIV_KEY }: { kid?: string; privKey?: string } = {}
): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const payload = b64url(
    JSON.stringify({
      aud: PROJECT_ID,
      iss: `https://securetoken.google.com/${PROJECT_ID}`,
      sub: 'token-user-123',
      email: 'artist@lagos.ng',
      name: 'Lagos Artist',
      iat: now - 10,
      auth_time: now - 10,
      exp: now + 3600,
      ...claims,
    })
  );
  const signingInput = Buffer.from(`${header}.${payload}`, 'utf8');
  const sig = crypto.sign('RSA-SHA256', signingInput, privKey);
  return `${header}.${payload}.${b64url(sig)}`;
}

function signPaystackWebhook(bodyStr: string, secret = PAYSTACK_SECRET): string {
  return crypto.createHmac('sha512', secret).update(Buffer.from(bodyStr, 'utf8')).digest('hex');
}

async function invokeRoute(
  handler: (req: any, res: any, pathname: string) => Promise<boolean>,
  {
    method = 'POST',
    pathname,
    headers = {},
    body = '',
  }: { method?: string; pathname: string; headers?: Record<string, string>; body?: string }
): Promise<{ status: number; json: any }> {
  const req = new EventEmitter() as any;
  req.method = method;
  req.headers = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
  );
  req.destroy = jest.fn();

  let statusCode = 0;
  let rawOut = '';
  const res = {
    writeHead: (code: number) => {
      statusCode = code;
    },
    end: (chunk?: string) => {
      if (chunk) rawOut += chunk;
    },
  };

  const promise = handler(req, res, pathname);
  process.nextTick(() => {
    if (body) req.emit('data', Buffer.from(body, 'utf8'));
    req.emit('end');
  });
  await promise;

  return {
    status: statusCode,
    json: rawOut ? JSON.parse(rawOut) : null,
  };
}

function makeResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (k: string) => headers[k.toLowerCase()] || null,
    },
    json: async () => body,
  };
}

interface MockFirestoreOpts {
  existingReceipt?: boolean;
  existingUser?: {
    credits: number;
    plan: string;
    unlockedProFeatures?: string[];
    unlockedExports?: string[];
  } | null;
  commitStatus?: number;
  beginStatus?: number;
  paystackTx?: Record<string, unknown>;
}

function buildMockFetch(opts: MockFirestoreOpts = {}) {
  const calls: Array<{ url: string; method: string; body: any }> = [];
  const commitCalls: any[] = [];
  let rollbackCount = 0;

  const fetchImpl = jest.fn(async (url: string, init: any = {}) => {
    const method = init.method || 'GET';
    const parsedBody = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    calls.push({ url, method, body: parsedBody });

    if (url.includes('securetoken@system.gserviceaccount.com')) {
      return makeResponse(200, { 'key-1': TEST_PUB_PEM }, { 'cache-control': 'max-age=3600' });
    }

    if (url.startsWith('https://api.paystack.co/transaction/verify/')) {
      return makeResponse(200, {
        status: true,
        data: opts.paystackTx || {
          status: 'success',
          reference: 'AFRO-pro-studio-1',
          amount: PLAN_CATALOG['pro-studio'].priceNgnMinor,
          currency: 'NGN',
          customer: { email: 'artist@lagos.ng' },
          metadata: { plan_id: 'pro-studio', uid: 'token-user-123' },
        },
      });
    }

    if (url.endsWith(':beginTransaction')) {
      const st = opts.beginStatus ?? 200;
      return makeResponse(st, st === 200 ? { transaction: 'tx-atomic-1' } : { error: 'boom' });
    }

    if (url.endsWith(':batchGet')) {
      const docs: string[] = parsedBody?.documents || [];
      const rows = docs.map((docName) => {
        if (docName.includes('/payment_receipts/')) {
          return opts.existingReceipt
            ? { found: { name: docName, fields: { reference: { stringValue: 'existing' } } } }
            : { missing: docName };
        }
        if (docName.includes('/users/')) {
          if (!opts.existingUser) return { missing: docName };
          return {
            found: {
              name: docName,
              fields: {
                credits: { integerValue: String(opts.existingUser.credits) },
                plan: { stringValue: opts.existingUser.plan },
                unlockedProFeatures: {
                  arrayValue: {
                    values: (opts.existingUser.unlockedProFeatures || []).map((v) => ({
                      stringValue: v,
                    })),
                  },
                },
                unlockedExports: {
                  arrayValue: {
                    values: (opts.existingUser.unlockedExports || []).map((v) => ({
                      stringValue: v,
                    })),
                  },
                },
              },
            },
          };
        }
        return { missing: docName };
      });
      return makeResponse(200, rows);
    }

    if (url.endsWith(':commit')) {
      commitCalls.push(parsedBody);
      const st = opts.commitStatus ?? 200;
      return makeResponse(st, st === 200 ? { writeResults: [] } : { error: 'commit failed' });
    }

    if (url.endsWith(':rollback')) {
      rollbackCount += 1;
      return makeResponse(200, {});
    }

    if (url.includes('/documents/users/')) {
      if (!opts.existingUser) return makeResponse(404, { error: 'not found' });
      return makeResponse(200, {
        name: url,
        fields: {
          credits: { integerValue: String(opts.existingUser.credits) },
          plan: { stringValue: opts.existingUser.plan },
          unlockedProFeatures: {
            arrayValue: {
              values: (opts.existingUser.unlockedProFeatures || []).map((v) => ({
                stringValue: v,
              })),
            },
          },
          unlockedExports: {
            arrayValue: {
              values: (opts.existingUser.unlockedExports || []).map((v) => ({
                stringValue: v,
              })),
            },
          },
        },
      });
    }

    return makeResponse(404, { error: 'unexpected url' });
  });

  return { fetchImpl, calls, commitCalls, getRollbackCount: () => rollbackCount };
}

describe('Payment & Entitlement Server Security', () => {
  // Requirement 1: Both webhook and verify validate amount & currency against PLAN_CATALOG
  describe('Requirement 1: Amount and currency validation against PLAN_CATALOG', () => {
    it('rejects an underpaid Paystack webhook with HTTP 400 and performs zero Firestore writes', async () => {
      const mock = buildMockFetch();
      const handler = createApiHandler({
        paystackSecretKey: PAYSTACK_SECRET,
        firebaseProjectId: PROJECT_ID,
        firestoreDatabaseId: DB_ID,
        fetchImpl: mock.fetchImpl as any,
        getAccessToken: async () => 'gcp-admin-token',
      });

      const body = JSON.stringify({
        event: 'charge.success',
        data: {
          status: 'success',
          reference: 'AFRO-pro-studio-underpaid',
          // Pro Pack requires 4,000,000 kobo (₦40,000), attacker only paid 500,000 kobo (₦5,000)
          amount: 500000,
          currency: 'NGN',
          customer: { email: 'attacker@example.com' },
          metadata: { plan_id: 'pro-studio', uid: 'uid-attacker' },
        },
      });

      const res = await invokeRoute(handler, {
        pathname: '/api/paystack/webhook',
        headers: { 'x-paystack-signature': signPaystackWebhook(body) },
        body,
      });

      expect(res.status).toBe(400);
      expect(res.json.ok).toBe(false);
      expect(mock.commitCalls).toHaveLength(0);
      expect(mock.calls.some((c) => c.url.includes('firestore.googleapis.com'))).toBe(false);
    });

    it('rejects a webhook with an unsupported currency with HTTP 400', async () => {
      const mock = buildMockFetch();
      const handler = createApiHandler({
        paystackSecretKey: PAYSTACK_SECRET,
        firebaseProjectId: PROJECT_ID,
        firestoreDatabaseId: DB_ID,
        fetchImpl: mock.fetchImpl as any,
        getAccessToken: async () => 'gcp-admin-token',
      });

      const body = JSON.stringify({
        event: 'charge.success',
        data: {
          status: 'success',
          reference: 'AFRO-single-master-ghs',
          amount: 500000,
          currency: 'GHS',
          metadata: { plan_id: 'single-master', uid: 'uid-1' },
        },
      });

      const res = await invokeRoute(handler, {
        pathname: '/api/paystack/webhook',
        headers: { 'x-paystack-signature': signPaystackWebhook(body) },
        body,
      });

      expect(res.status).toBe(400);
      expect(res.json.ok).toBe(false);
      expect(mock.commitCalls).toHaveLength(0);
    });

    it('rejects /api/paystack/verify when Paystack returns underpaid amount or wrong currency', async () => {
      const token = signFirebaseJwt({ sub: 'token-user-123' });

      // Underpaid NGN
      const mockUnderpaid = buildMockFetch({
        paystackTx: {
          status: 'success',
          reference: 'AFRO-label-underpaid',
          amount: 500000, // Label pack costs 7,500,000 kobo
          currency: 'NGN',
          metadata: { plan_id: 'label-desk', uid: 'token-user-123' },
        },
      });
      const handler1 = createApiHandler({
        paystackSecretKey: PAYSTACK_SECRET,
        firebaseProjectId: PROJECT_ID,
        firestoreDatabaseId: DB_ID,
        fetchImpl: mockUnderpaid.fetchImpl as any,
        getAccessToken: async () => 'gcp-admin-token',
      });
      const r1 = await invokeRoute(handler1, {
        pathname: '/api/paystack/verify',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ reference: 'AFRO-label-underpaid', planId: 'label-desk', currency: 'NGN' }),
      });
      expect(r1.status).toBe(400);
      expect(r1.json.verified).toBe(false);
      expect(mockUnderpaid.commitCalls).toHaveLength(0);

      // Currency mismatch (paid USD 500 cents while requesting NGN)
      const mockWrongCurr = buildMockFetch({
        paystackTx: {
          status: 'success',
          reference: 'AFRO-single-wrong-curr',
          amount: 500,
          currency: 'USD',
          metadata: { plan_id: 'single-master', uid: 'token-user-123' },
        },
      });
      const handler2 = createApiHandler({
        paystackSecretKey: PAYSTACK_SECRET,
        firebaseProjectId: PROJECT_ID,
        firestoreDatabaseId: DB_ID,
        fetchImpl: mockWrongCurr.fetchImpl as any,
        getAccessToken: async () => 'gcp-admin-token',
      });
      const r2 = await invokeRoute(handler2, {
        pathname: '/api/paystack/verify',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ reference: 'AFRO-single-wrong-curr', planId: 'single-master', currency: 'NGN' }),
      });
      expect(r2.status).toBe(400);
      expect(r2.json.verified).toBe(false);
      expect(mockWrongCurr.commitCalls).toHaveLength(0);
    });

    it('validates exact USD minor units accurately via validatePlanPayment', () => {
      expect(
        validatePlanPayment({ planId: 'artist-ep', amountMinor: 2000, currency: 'USD', expectedCurrency: 'USD' }).ok
      ).toBe(true);
      expect(
        validatePlanPayment({ planId: 'artist-ep', amountMinor: 1999, currency: 'USD', expectedCurrency: 'USD' }).ok
      ).toBe(false);
    });
  });

  // Requirement 3: Atomic Firestore transaction for receipt + credits; non-200 on failure
  describe('Requirement 3: Atomic Firestore transaction and non-200 error handling', () => {
    it('commits both payment_receipts/{ref} and users/{uid} credit update in ONE Firestore transaction', async () => {
      const mock = buildMockFetch({
        existingReceipt: false,
        existingUser: { credits: 3, plan: 'free' },
      });
      const handler = createApiHandler({
        paystackSecretKey: PAYSTACK_SECRET,
        firebaseProjectId: PROJECT_ID,
        firestoreDatabaseId: DB_ID,
        fetchImpl: mock.fetchImpl as any,
        getAccessToken: async () => 'gcp-admin-token',
      });

      const token = signFirebaseJwt({ sub: 'token-user-123' });
      const res = await invokeRoute(handler, {
        pathname: '/api/paystack/verify',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({
          reference: 'AFRO-pro-studio-1',
          planId: 'pro-studio',
          currency: 'NGN',
        }),
      });

      expect(res.status).toBe(200);
      expect(res.json.verified).toBe(true);
      expect(res.json.entitlements.credits).toBe(28); // 3 existing + 25 Pro Pack
      expect(res.json.entitlements.plan).toBe('pro');

      // Exactly ONE atomic commit containing BOTH receipt write (exists: false) and user write
      expect(mock.commitCalls).toHaveLength(1);
      const commitPayload = mock.commitCalls[0];
      expect(commitPayload.transaction).toBe('tx-atomic-1');
      expect(commitPayload.writes).toHaveLength(2);
      expect(commitPayload.writes[0].currentDocument).toEqual({ exists: false });
      expect(commitPayload.writes[0].update.name).toContain('/payment_receipts/AFRO-pro-studio-1');
      expect(commitPayload.writes[1].update.name).toContain('/users/token-user-123');
      expect(commitPayload.writes[1].update.fields.credits.integerValue).toBe('28');
      expect(commitPayload.writes[1].update.fields.plan.stringValue).toBe('pro');
    });

    it('returns non-200 (502) from BOTH verify and webhook when the Firestore transaction fails', async () => {
      const mockVerifyFail = buildMockFetch({ commitStatus: 500 });
      const verifyHandler = createApiHandler({
        paystackSecretKey: PAYSTACK_SECRET,
        firebaseProjectId: PROJECT_ID,
        firestoreDatabaseId: DB_ID,
        fetchImpl: mockVerifyFail.fetchImpl as any,
        getAccessToken: async () => 'gcp-admin-token',
      });

      const token = signFirebaseJwt({ sub: 'token-user-123' });
      const verifyRes = await invokeRoute(verifyHandler, {
        pathname: '/api/paystack/verify',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({
          reference: 'AFRO-pro-studio-1',
          planId: 'pro-studio',
          currency: 'NGN',
        }),
      });
      expect(verifyRes.status).toBe(502);
      expect(verifyRes.json.verified).toBe(false);
      expect(mockVerifyFail.getRollbackCount()).toBe(1);

      // Webhook must also return non-200 when Firestore commit fails so Paystack retries
      const mockWebhookFail = buildMockFetch({ commitStatus: 503 });
      const webhookHandler = createApiHandler({
        paystackSecretKey: PAYSTACK_SECRET,
        firebaseProjectId: PROJECT_ID,
        firestoreDatabaseId: DB_ID,
        fetchImpl: mockWebhookFail.fetchImpl as any,
        getAccessToken: async () => 'gcp-admin-token',
      });
      const whBody = JSON.stringify({
        event: 'charge.success',
        data: {
          status: 'success',
          reference: 'AFRO-pro-studio-wh-fail',
          amount: PLAN_CATALOG['pro-studio'].priceNgnMinor,
          currency: 'NGN',
          customer: { email: 'artist@lagos.ng' },
          metadata: { plan_id: 'pro-studio', uid: 'token-user-123' },
        },
      });
      const whRes = await invokeRoute(webhookHandler, {
        pathname: '/api/paystack/webhook',
        headers: { 'x-paystack-signature': signPaystackWebhook(whBody) },
        body: whBody,
      });
      expect(whRes.status).toBe(502);
      expect(whRes.json.ok).toBe(false);
    });
  });

  // Requirement 4: Verify requires a Firebase ID token and takes uid exclusively from it
  describe('Requirement 4: Firebase ID token authentication and uid binding', () => {
    it('rejects /api/paystack/verify with HTTP 401 when Firebase ID token is missing or invalid', async () => {
      const mock = buildMockFetch();
      const handler = createApiHandler({
        paystackSecretKey: PAYSTACK_SECRET,
        firebaseProjectId: PROJECT_ID,
        firestoreDatabaseId: DB_ID,
        fetchImpl: mock.fetchImpl as any,
        getAccessToken: async () => 'gcp-admin-token',
      });

      const missing = await invokeRoute(handler, {
        pathname: '/api/paystack/verify',
        body: JSON.stringify({ reference: 'AFRO-pro-studio-1', planId: 'pro-studio', uid: 'spoofed' }),
      });
      expect(missing.status).toBe(401);
      expect(missing.json.verified).toBe(false);

      // Expired JWT
      const expiredToken = signFirebaseJwt({ exp: Math.floor(Date.now() / 1000) - 60 });
      const expiredRes = await invokeRoute(handler, {
        pathname: '/api/paystack/verify',
        headers: { authorization: `Bearer ${expiredToken}` },
        body: JSON.stringify({ reference: 'AFRO-pro-studio-1', planId: 'pro-studio' }),
      });
      expect(expiredRes.status).toBe(401);
    });

    it('ignores spoofed body.uid and credits strictly the uid decoded from the verified Firebase ID token', async () => {
      const mock = buildMockFetch({
        existingUser: { credits: 0, plan: 'free' },
        paystackTx: {
          status: 'success',
          reference: 'AFRO-single-master-auth',
          amount: PLAN_CATALOG['single-master'].priceNgnMinor,
          currency: 'NGN',
          customer: { email: 'real@lagos.ng' },
          metadata: { plan_id: 'single-master' },
        },
      });
      const handler = createApiHandler({
        paystackSecretKey: PAYSTACK_SECRET,
        firebaseProjectId: PROJECT_ID,
        firestoreDatabaseId: DB_ID,
        fetchImpl: mock.fetchImpl as any,
        getAccessToken: async () => 'gcp-admin-token',
      });

      const token = signFirebaseJwt({ sub: 'verified-uid-from-jwt' });
      const res = await invokeRoute(handler, {
        pathname: '/api/paystack/verify',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({
          reference: 'AFRO-single-master-auth',
          planId: 'single-master',
          currency: 'NGN',
          uid: 'attacker-spoofed-uid',
        }),
      });

      expect(res.status).toBe(200);
      expect(res.json.entitlements.uid).toBe('verified-uid-from-jwt');
      expect(mock.commitCalls[0].writes[1].update.name).toContain('/users/verified-uid-from-jwt');
      expect(mock.commitCalls[0].writes[1].update.name).not.toContain('attacker-spoofed-uid');
    });

    it('rejects /api/paystack/verify with HTTP 403 when Paystack metadata.uid belongs to another user', async () => {
      const mock = buildMockFetch({
        paystackTx: {
          status: 'success',
          reference: 'AFRO-pro-other-user',
          amount: PLAN_CATALOG['pro-studio'].priceNgnMinor,
          currency: 'NGN',
          metadata: { plan_id: 'pro-studio', uid: 'different-owner-uid' },
        },
      });
      const handler = createApiHandler({
        paystackSecretKey: PAYSTACK_SECRET,
        firebaseProjectId: PROJECT_ID,
        firestoreDatabaseId: DB_ID,
        fetchImpl: mock.fetchImpl as any,
        getAccessToken: async () => 'gcp-admin-token',
      });

      const token = signFirebaseJwt({ sub: 'attacker-uid' });
      const res = await invokeRoute(handler, {
        pathname: '/api/paystack/verify',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ reference: 'AFRO-pro-other-user', planId: 'pro-studio', currency: 'NGN' }),
      });

      expect(res.status).toBe(403);
      expect(mock.commitCalls).toHaveLength(0);
    });
  });

  // Requirement 2: Server-side enforcement of credits, plan, and unlocks
  describe('Requirement 2: Server-side entitlement enforcement endpoints', () => {
    it('enforces export credit consumption and feature unlocks atomically on the server', async () => {
      const token = signFirebaseJwt({ sub: 'studio-uid-7' });

      // Insufficient credits -> 402
      const mockEmpty = buildMockFetch({ existingUser: { credits: 0, plan: 'free' } });
      const hEmpty = createApiHandler({
        paystackSecretKey: PAYSTACK_SECRET,
        firebaseProjectId: PROJECT_ID,
        firestoreDatabaseId: DB_ID,
        fetchImpl: mockEmpty.fetchImpl as any,
        getAccessToken: async () => 'gcp-admin-token',
      });
      const deniedExport = await invokeRoute(hEmpty, {
        pathname: '/api/entitlements/consume-export',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ exportKey: 'track-1_balanced', trackCount: 1 }),
      });
      expect(deniedExport.status).toBe(402);
      expect(mockEmpty.commitCalls).toHaveLength(0);

      // Sufficient credits -> deducts 2 credits and appends unlockedProFeatures in Firestore
      const mockFunded = buildMockFetch({ existingUser: { credits: 5, plan: 'free' } });
      const hFunded = createApiHandler({
        paystackSecretKey: PAYSTACK_SECRET,
        firebaseProjectId: PROJECT_ID,
        firestoreDatabaseId: DB_ID,
        fetchImpl: mockFunded.fetchImpl as any,
        getAccessToken: async () => 'gcp-admin-token',
      });
      const unlockRes = await invokeRoute(hFunded, {
        pathname: '/api/entitlements/unlock-feature',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ featureId: 'ai_stem_separation' }),
      });
      expect(unlockRes.status).toBe(200);
      expect(unlockRes.json.entitlements.credits).toBe(3); // 5 - 2
      expect(unlockRes.json.entitlements.unlockedProFeatures).toContain('ai_stem_separation');
      expect(mockFunded.commitCalls).toHaveLength(1);
    });
  });
});
