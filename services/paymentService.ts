import PaystackPop from '@paystack/inline-js';

import { PlanTier, ServerEntitlements } from '../types';
import { getFirebaseIdToken } from './firebaseAuthService';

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
  entitlements?: ServerEntitlements;
}

export interface PaymentRequest {
  email: string;
  customerName?: string;
  uid?: string;
  plan: CreditPlan;
  currency: SupportedCurrency;
  getIdToken?: () => Promise<string | null>;
  hostnameOverride?: string;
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

export function isLocalDevHostname(hostname?: string): boolean {
  const host = (
    hostname !== undefined
      ? hostname
      : typeof window !== 'undefined'
      ? window.location?.hostname || ''
      : ''
  )
    .trim()
    .toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
}

/**
 * Resolves the server verification URL.
 * On any deployed (non-local) origin, server verification is ALWAYS enforced and never skipped.
 */
export function resolvePaymentVerifyUrl(hostname?: string): string {
  const configuredUrl = (
    (typeof process !== 'undefined' && process.env?.VITE_PAYMENT_VERIFY_URL) ||
    ''
  ).trim();
  if (configuredUrl) return configuredUrl;

  const isLocal = isLocalDevHostname(hostname);
  if (!isLocal) {
    return '/api/paystack/verify';
  }

  if (getPaystackKeyMode() === 'live') {
    return '/api/paystack/verify';
  }

  return '';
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

export async function verifyTransactionWithServer(
  reference: string,
  plan: CreditPlan,
  email: string,
  amountMinor: number,
  currency: SupportedCurrency,
  options: {
    getIdToken?: () => Promise<string | null>;
    hostnameOverride?: string;
  } = {}
): Promise<{
  ok: boolean;
  verifiedByServer: boolean;
  entitlements?: ServerEntitlements;
  message?: string;
}> {
  const verifyUrl = resolvePaymentVerifyUrl(options.hostnameOverride);
  if (!verifyUrl) {
    return {
      ok: false,
      verifiedByServer: false,
      message: 'Server payment verification endpoint is required.',
    };
  }

  const tokenFn = options.getIdToken || (() => getFirebaseIdToken());
  const idToken = await tokenFn();
  if (!idToken) {
    return {
      ok: false,
      verifiedByServer: false,
      message: `Please sign in to verify your payment. Save reference: ${reference}`,
    };
  }

  try {
    const res = await fetch(verifyUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        reference,
        planId: plan.id,
        email,
        amountMinor,
        currency,
      }),
    });

    const payload = (await res.json().catch(() => ({}))) as {
      verified?: boolean;
      success?: boolean;
      message?: string;
      entitlements?: ServerEntitlements;
    };

    if (!res.ok) {
      return {
        ok: false,
        verifiedByServer: false,
        message:
          payload.message ||
          `Server verification returned HTTP ${res.status}. Reference: ${reference}`,
      };
    }

    const verified = Boolean(payload.verified ?? payload.success);
    if (!verified) {
      return {
        ok: false,
        verifiedByServer: false,
        message: payload.message || `Payment could not be verified on server. Reference: ${reference}`,
      };
    }

    return {
      ok: true,
      verifiedByServer: true,
      entitlements: payload.entitlements,
    };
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
  getIdToken,
  hostnameOverride,
  onLoad,
  onSuccess,
  onCancel,
  onError,
}: PaymentRequest): void => {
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

  const verifyUrl = resolvePaymentVerifyUrl(hostnameOverride);
  const amountMinor = getPlanAmountMinor(plan, currency);
  const reference = generatePaymentReference(plan.id);
  const nameParts = (customerName || '').trim().split(/\s+/).filter(Boolean);

  const launchTransaction = () => {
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
        onSuccess: async (transaction: {
          id?: string | number;
          reference?: string;
          status?: string;
          message?: string;
        }) => {
          const ref = transaction?.reference || reference;
          const verification = await verifyTransactionWithServer(
            ref,
            plan,
            trimmedEmail,
            amountMinor,
            currency,
            { getIdToken, hostnameOverride }
          );
          if (!verification.ok || !verification.verifiedByServer) {
            onError(verification.message || 'Payment verification failed.');
            return;
          }
          onSuccess({
            id: transaction?.id,
            reference: ref,
            status: transaction?.status || 'success',
            message: transaction?.message,
            verifiedByServer: true,
            entitlements: verification.entitlements,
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

  // Never open checkout without a verified auth session when server verification is required
  if (verifyUrl) {
    const tokenFn = getIdToken || (() => getFirebaseIdToken());
    Promise.resolve(tokenFn())
      .then((token) => {
        if (!token) {
          onError('Please sign in to your account before purchasing credits.');
          return;
        }
        launchTransaction();
      })
      .catch(() => {
        onError('Please sign in to your account before purchasing credits.');
      });
    return;
  }

  onError('Server payment verification endpoint is required before checkout.');
};
