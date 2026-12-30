const mockNewTransaction = jest.fn();

jest.mock('@paystack/inline-js', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    newTransaction: mockNewTransaction,
  })),
}));

import {
  CREDIT_PLANS,
  formatPlanPrice,
  generatePaymentReference,
  getPaystackKeyMode,
  getPlanAmountMinor,
  initiatePaystackPayment,
  isValidEmail,
  resolvePaymentVerifyUrl,
} from '../services/paymentService';

describe('Paystack v2 Payment Service (Requirement 5: Never Skip Verification)', () => {
  const originalKey = process.env.VITE_PAYSTACK_PUBLIC_KEY;
  const originalVerify = process.env.VITE_PAYMENT_VERIFY_URL;
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockNewTransaction.mockReset();
    delete process.env.VITE_PAYSTACK_PUBLIC_KEY;
    delete process.env.VITE_PAYMENT_VERIFY_URL;
    global.fetch = jest.fn() as unknown as typeof fetch;
  });

  afterAll(() => {
    if (originalKey !== undefined) process.env.VITE_PAYSTACK_PUBLIC_KEY = originalKey;
    else delete process.env.VITE_PAYSTACK_PUBLIC_KEY;
    if (originalVerify !== undefined) process.env.VITE_PAYMENT_VERIFY_URL = originalVerify;
    else delete process.env.VITE_PAYMENT_VERIFY_URL;
    global.fetch = originalFetch;
  });

  it('validates customer emails and generates Paystack-safe references', () => {
    expect(isValidEmail('artist@lagos.ng')).toBe(true);
    expect(isValidEmail('invalid-email')).toBe(false);
    expect(isValidEmail('')).toBe(false);

    const ref = generatePaymentReference('pro-studio');
    expect(ref).toMatch(/^AFRO-pro-studio-\d+-[A-Z0-9]+$/);
  });

  it('converts NGN and USD plan amounts to minor units (kobo/cents) accurately', () => {
    const pro = CREDIT_PLANS.find((p) => p.id === 'pro-studio')!;
    expect(getPlanAmountMinor(pro, 'NGN')).toBe(4000000);
    expect(getPlanAmountMinor(pro, 'USD')).toBe(4000);
    expect(formatPlanPrice(pro, 'NGN')).toBe('₦40,000');
    expect(formatPlanPrice(pro, 'USD')).toBe('$40');
  });

  it('always resolves /api/paystack/verify on deployed hostnames even with pk_test keys', () => {
    process.env.VITE_PAYSTACK_PUBLIC_KEY = 'pk_test_demo1234567890';
    expect(resolvePaymentVerifyUrl('afromaster-studio-la3urceaka-ey.a.run.app')).toBe(
      '/api/paystack/verify'
    );
    expect(resolvePaymentVerifyUrl('afromaster.com')).toBe('/api/paystack/verify');
  });

  it('never skips verification on deployed site when server returns HTTP 503', async () => {
    process.env.VITE_PAYSTACK_PUBLIC_KEY = 'pk_test_demo1234567890';

    const onSuccess = jest.fn();
    const onCancel = jest.fn();
    const onError = jest.fn();

    mockNewTransaction.mockImplementation((opts) => {
      opts.onSuccess({ id: 101, reference: opts.reference, status: 'success' });
    });

    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ verified: false, message: 'Server Paystack secret key not configured.' }),
    });

    initiatePaystackPayment({
      email: 'artist@lagos.ng',
      plan: CREDIT_PLANS[0],
      currency: 'NGN',
      hostnameOverride: 'afromaster-studio-la3urceaka-ey.a.run.app',
      getIdToken: async () => 'firebase-jwt-token',
      onSuccess,
      onCancel,
      onError,
    });

    await new Promise((r) => setTimeout(r, 20));

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/paystack/verify',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer firebase-jwt-token',
        }),
      })
    );
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('not configured'));
  });

  it('blocks checkout before opening Paystack when user has no Firebase ID token', async () => {
    process.env.VITE_PAYSTACK_PUBLIC_KEY = 'pk_live_demo1234567890';
    const onError = jest.fn();

    initiatePaystackPayment({
      email: 'artist@lagos.ng',
      plan: CREDIT_PLANS[0],
      currency: 'NGN',
      hostnameOverride: 'afromaster.com',
      getIdToken: async () => null,
      onSuccess: jest.fn(),
      onCancel: jest.fn(),
      onError,
    });

    await new Promise((r) => setTimeout(r, 20));
    expect(mockNewTransaction).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/sign in/i));
  });

  it('succeeds only after server verifies with Bearer token and returns authoritative entitlements', async () => {
    process.env.VITE_PAYSTACK_PUBLIC_KEY = 'pk_live_demo1234567890';
    expect(getPaystackKeyMode()).toBe('live');

    const onSuccess = jest.fn();
    const onError = jest.fn();

    mockNewTransaction.mockImplementation((opts) => {
      opts.onSuccess({ id: 99, reference: opts.reference, status: 'success' });
    });

    const serverEntitlements = {
      uid: 'uid-real',
      credits: 10,
      plan: 'ep',
      unlockedProFeatures: [],
      unlockedExports: [],
    };

    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ verified: true, entitlements: serverEntitlements }),
    });

    initiatePaystackPayment({
      email: 'burna@studio.ng',
      customerName: 'Lagos Producer',
      plan: CREDIT_PLANS[1],
      currency: 'NGN',
      hostnameOverride: 'afromaster.com',
      getIdToken: async () => 'valid-firebase-id-token',
      onSuccess,
      onCancel: jest.fn(),
      onError,
    });

    await new Promise((r) => setTimeout(r, 20));

    expect(mockNewTransaction).toHaveBeenCalledTimes(1);
    const callArg = mockNewTransaction.mock.calls[0][0];
    expect(callArg.amount).toBe(2000000);
    expect(callArg.currency).toBe('NGN');

    expect(onSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: callArg.reference,
        verifiedByServer: true,
        entitlements: serverEntitlements,
      })
    );
    expect(onError).not.toHaveBeenCalled();
  });
});
