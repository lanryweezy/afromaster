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
} from '../services/paymentService';

describe('Paystack v2 Payment Service', () => {
  const originalKey = process.env.VITE_PAYSTACK_PUBLIC_KEY;
  const originalVerify = process.env.VITE_PAYMENT_VERIFY_URL;

  beforeEach(() => {
    mockNewTransaction.mockReset();
    delete process.env.VITE_PAYSTACK_PUBLIC_KEY;
    delete process.env.VITE_PAYMENT_VERIFY_URL;
  });

  afterAll(() => {
    if (originalKey !== undefined) process.env.VITE_PAYSTACK_PUBLIC_KEY = originalKey;
    else delete process.env.VITE_PAYSTACK_PUBLIC_KEY;
    if (originalVerify !== undefined) process.env.VITE_PAYMENT_VERIFY_URL = originalVerify;
    else delete process.env.VITE_PAYMENT_VERIFY_URL;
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

  it('reports unconfigured error when VITE_PAYSTACK_PUBLIC_KEY is missing', () => {
    expect(getPaystackKeyMode()).toBe('unconfigured');
    const onError = jest.fn();
    initiatePaystackPayment({
      email: 'artist@lagos.ng',
      plan: CREDIT_PLANS[0],
      currency: 'NGN',
      onSuccess: jest.fn(),
      onCancel: jest.fn(),
      onError,
    });
    expect(mockNewTransaction).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('VITE_PAYSTACK_PUBLIC_KEY'));
  });

  it('launches Paystack v2 newTransaction with proper kobo amount and triggers onSuccess', async () => {
    process.env.VITE_PAYSTACK_PUBLIC_KEY = 'pk_test_demo1234567890';
    expect(getPaystackKeyMode()).toBe('test');

    const onSuccess = jest.fn();
    const onCancel = jest.fn();
    const onError = jest.fn();

    mockNewTransaction.mockImplementation((opts) => {
      opts.onSuccess({ id: 99, reference: opts.reference, status: 'success' });
    });

    initiatePaystackPayment({
      email: 'burna@studio.ng',
      customerName: 'Lagos Producer',
      plan: CREDIT_PLANS[1], // Artist Pack: 20,000 NGN -> 2,000,000 kobo
      currency: 'NGN',
      onSuccess,
      onCancel,
      onError,
    });

    expect(mockNewTransaction).toHaveBeenCalledTimes(1);
    const callArg = mockNewTransaction.mock.calls[0][0];
    expect(callArg.key).toBe('pk_test_demo1234567890');
    expect(callArg.email).toBe('burna@studio.ng');
    expect(callArg.amount).toBe(2000000);
    expect(callArg.currency).toBe('NGN');
    expect(callArg.firstName).toBe('Lagos');
    expect(callArg.lastName).toBe('Producer');

    await Promise.resolve();
    expect(onSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: callArg.reference,
        status: 'success',
        verifiedByServer: false,
      })
    );
    expect(onError).not.toHaveBeenCalled();
  });
});
