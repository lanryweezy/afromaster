import PaystackPop from '@paystack/inline-js';

import { PlanTier } from '../types';

export type SupportedCurrency = 'NGN' | 'USD';
export type BillingCycle = 'one_time' | 'monthly';

export interface CreditPlan {
  id: string;
  name: string;
  credits: number;
  priceNgn: number;
  priceUsd: number;
  tagline: string;
  features: string[];
  recommended?: boolean;
  billingCycle: BillingCycle;
  tierGrant: PlanTier;
  unlocksProSuite?: boolean;
}

export const CREDIT_PLANS: CreditPlan[] = [
  {
    id: 'single-master',
    name: 'Starter',
    credits: 2,
    priceNgn: 5000,
    priceUsd: 5,
    tagline: 'Master and download 2 songs',
    billingCycle: 'one_time',
    tierGrant: 'free',
    features: [
      '2 song downloads (WAV, FLAC, 320 kbps MP3)',
      '3 mastered versions per song',
      'Reference track matching and song tags',
      'Credits never expire',
    ],
  },
  {
    id: 'artist-ep',
    name: 'Artist Pack',
    credits: 10,
    priceNgn: 20000,
    priceUsd: 20,
    tagline: 'Save 20% per song for EPs and singles',
    recommended: true,
    billingCycle: 'one_time',
    tierGrant: 'ep',
    features: [
      '10 song downloads that never expire',
      'Album track ordering and fade editor',
      'Use credits to unlock stem splitting anytime',
      'WAV, FLAC, MP3, and 30s promo videos',
    ],
  },
  {
    id: 'pro-studio',
    name: 'Pro Pack',
    credits: 25,
    priceNgn: 40000,
    priceUsd: 40,
    tagline: 'Save 36% per song with every Pro tool unlocked',
    billingCycle: 'one_time',
    tierGrant: 'pro',
    unlocksProSuite: true,
    features: [
      '25 song downloads that never expire',
      'Unlimited stem splitting (Vocals, Drums, Bass, Keys)',
      'All 5 genre sound targets and full reference match',
      'Album ordering, fades, and ZIP downloads',
    ],
  },
  {
    id: 'label-desk',
    name: 'Label Pack',
    credits: 60,
    priceNgn: 75000,
    priceUsd: 75,
    tagline: 'Save 50% per song for labels and frequent drops',
    billingCycle: 'one_time',
    tierGrant: 'label',
    unlocksProSuite: true,
    features: [
      '60 song downloads that never expire',
      'Unlimited stem splitting and stem polish',
      'All genre targets and full reference match',
      'Continuous album exports and vinyl ready masters',
    ],
  },
];

export const SUBSCRIPTION_PLANS: CreditPlan[] = [];

export const ALL_PLANS: CreditPlan[] = [...CREDIT_PLANS];

export interface PaystackTransactionResult {
  id?: string | number;
  reference: string;
  status?: string;
  message?: string;
  verifiedByServer: boolean;
}

export interface PaymentRequest {
  email: string;
  customerName?: string;
  plan: CreditPlan;
  currency: SupportedCurrency;
  onLoad?: () => void;
  onSuccess: (result: PaystackTransactionResult) => void;
  onCancel: () => void;
  onError: (message: string) => void;
}

export function formatPlanPrice(plan: CreditPlan, currency: SupportedCurrency): string {
  if (currency === 'USD') {
    return `$${plan.priceUsd.toLocaleString('en-US')}`;
  }
  return `₦${plan.priceNgn.toLocaleString('en-NG')}`;
}

export function formatPerTrackPrice(plan: CreditPlan, currency: SupportedCurrency): string {
  if (currency === 'USD') {
    return `$${(plan.priceUsd / plan.credits).toFixed(2)}/track`;
  }
  return `₦${Math.round(plan.priceNgn / plan.credits).toLocaleString('en-NG')}/track`;
}

export function getPlanAmountMinor(plan: CreditPlan, currency: SupportedCurrency): number {
  const major = currency === 'USD' ? plan.priceUsd : plan.priceNgn;
  return Math.round(major * 100);
}

export function getPaystackPublicKey(): string {
  return (
    (typeof process !== 'undefined' && process.env?.VITE_PAYSTACK_PUBLIC_KEY) ||
    ''
  ).trim();
}

export function getPaystackKeyMode(): 'live' | 'test' | 'unconfigured' {
  const key = getPaystackPublicKey();
  if (!key) return 'unconfigured';
  if (key.startsWith('pk_live_')) return 'live';
  if (key.startsWith('pk_test_')) return 'test';
  return 'unconfigured';
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/**
 * Generates a Paystack-safe unique reference (alphanumeric, -, ., = only).
 */
export function generatePaymentReference(planId: string): string {
  const safePlan = planId.replace(/[^a-zA-Z0-9-]/g, '');
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `AFRO-${safePlan}-${Date.now()}-${rand}`;
}

async function verifyTransactionWithServer(
  reference: string,
  plan: CreditPlan,
  email: string,
  amountMinor: number,
  currency: SupportedCurrency,
  uid?: string
): Promise<{ ok: boolean; verifiedByServer: boolean; message?: string }> {
  const configuredUrl =
    (typeof process !== 'undefined' && process.env?.VITE_PAYMENT_VERIFY_URL) || '';
  const keyMode = getPaystackKeyMode();
  const verifyUrl =
    configuredUrl ||
    (keyMode === 'live' && typeof window !== 'undefined' ? '/api/paystack/verify' : '');

  if (!verifyUrl) {
    return { ok: true, verifiedByServer: false };
  }

  try {
    const res = await fetch(verifyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reference,
        planId: plan.id,
        email,
        amountMinor,
        currency,
        uid,
      }),
    });

    if (res.status === 503 && !configuredUrl) {
      // Server secret not yet set while testing; allow local flow gracefully
      return { ok: true, verifiedByServer: false };
    }

    if (!res.ok) {
      return {
        ok: false,
        verifiedByServer: false,
        message: `Server verification returned HTTP ${res.status}. Reference: ${reference}`,
      };
    }

    const payload = (await res.json()) as { verified?: boolean; success?: boolean; message?: string };
    const verified = Boolean(payload.verified ?? payload.success);
    if (!verified) {
      return {
        ok: false,
        verifiedByServer: false,
        message: payload.message || `Payment could not be verified on server. Reference: ${reference}`,
      };
    }

    return { ok: true, verifiedByServer: true };
  } catch (err) {
    return {
      ok: false,
      verifiedByServer: false,
      message:
        err instanceof Error
          ? `Could not reach verification server (${err.message}). Save reference: ${reference}`
          : `Verification failed. Save reference: ${reference}`,
    };
  }
}

/**
 * Launches Paystack Inline v2 Checkout using the bundled @paystack/inline-js SDK.
 * Uses official v2 `newTransaction` callbacks (`onSuccess`, `onCancel`, `onError`, `onLoad`).
 */
export const initiatePaystackPayment = ({
  email,
  customerName,
  uid,
  plan,
  currency,
  onLoad,
  onSuccess,
  onCancel,
  onError,
}: PaymentRequest & { uid?: string }): void => {
  const publicKey = getPaystackPublicKey();

  if (!publicKey || (!publicKey.startsWith('pk_test_') && !publicKey.startsWith('pk_live_'))) {
    onError(
      'Paystack checkout is not configured yet. Add VITE_PAYSTACK_PUBLIC_KEY (pk_test_... or pk_live_...) in your .env file and rebuild.'
    );
    return;
  }

  const trimmedEmail = email.trim();
  if (!isValidEmail(trimmedEmail)) {
    onError('Please enter a valid email address so Paystack can send your receipt.');
    return;
  }

  const amountMinor = getPlanAmountMinor(plan, currency);
  const reference = generatePaymentReference(plan.id);
  const nameParts = (customerName || '').trim().split(/\s+/).filter(Boolean);

  try {
    const PaystackCtor = (PaystackPop as unknown as { default?: typeof PaystackPop }).default || PaystackPop;
    const paystack = new PaystackCtor();

    paystack.newTransaction({
      key: publicKey,
      email: trimmedEmail,
      firstName: nameParts[0] || undefined,
      lastName: nameParts.slice(1).join(' ') || undefined,
      amount: amountMinor,
      currency,
      reference,
      metadata: {
        plan_id: plan.id,
        credits: plan.credits,
        uid: uid || undefined,
        custom_fields: [
          {
            display_name: 'Package',
            variable_name: 'package',
            value: `Afromaster: ${plan.name} (${plan.credits} credits)`,
          },
        ],
      },
      onLoad: () => {
        onLoad?.();
      },
      onSuccess: async (transaction: { id?: string | number; reference?: string; status?: string; message?: string }) => {
        const ref = transaction?.reference || reference;
        const verification = await verifyTransactionWithServer(
          ref,
          plan,
          trimmedEmail,
          amountMinor,
          currency,
          uid
        );
        if (!verification.ok) {
          onError(verification.message || 'Payment verification failed.');
          return;
        }
        onSuccess({
          id: transaction?.id,
          reference: ref,
          status: transaction?.status || 'success',
          message: transaction?.message,
          verifiedByServer: verification.verifiedByServer,
        });
      },
      onCancel: () => {
        onCancel();
      },
      onError: (err: { message?: string }) => {
        onError(err?.message || 'Paystack checkout encountered an error. Please try again.');
      },
    });
  } catch (err) {
    onError(err instanceof Error ? err.message : 'Unable to initialize Paystack checkout.');
  }
};
