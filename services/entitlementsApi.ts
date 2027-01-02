import { ProFeatureId, ServerEntitlements } from '../types';

export interface EntitlementActionResult {
  ok: boolean;
  entitlements?: ServerEntitlements;
  message?: string;
}

export async function fetchServerEntitlements(
  idToken: string
): Promise<EntitlementActionResult> {
  if (!idToken) {
    return { ok: false, message: 'Sign in required.' };
  }
  try {
    const res = await fetch('/api/entitlements', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: 'application/json',
      },
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      entitlements?: ServerEntitlements;
      message?: string;
    };
    if (!res.ok || !body.ok || !body.entitlements) {
      return { ok: false, message: body.message || `HTTP ${res.status}` };
    }
    return { ok: true, entitlements: body.entitlements };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Unable to reach entitlements server.',
    };
  }
}

export async function consumeExportCreditsOnServer(
  idToken: string,
  exportKey: string,
  trackCount: number,
  masteringTier: 'standard' | 'stem-aware' = 'standard'
): Promise<EntitlementActionResult> {
  if (!idToken) {
    return { ok: false, message: 'Sign in required to spend credits.' };
  }
  try {
    const res = await fetch('/api/entitlements/consume-export', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ exportKey, trackCount, masteringTier }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      entitlements?: ServerEntitlements;
      message?: string;
    };
    if (!res.ok || !body.ok || !body.entitlements) {
      return {
        ok: false,
        entitlements: body.entitlements,
        message: body.message || `HTTP ${res.status}`,
      };
    }
    return { ok: true, entitlements: body.entitlements };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Unable to reach entitlements server.',
    };
  }
}

export async function unlockFeatureOnServer(
  idToken: string,
  featureId: ProFeatureId
): Promise<EntitlementActionResult> {
  if (!idToken) {
    return { ok: false, message: 'Sign in required to unlock studio tools.' };
  }
  try {
    const res = await fetch('/api/entitlements/unlock-feature', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ featureId }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      entitlements?: ServerEntitlements;
      message?: string;
    };
    if (!res.ok || !body.ok || !body.entitlements) {
      return {
        ok: false,
        entitlements: body.entitlements,
        message: body.message || `HTTP ${res.status}`,
      };
    }
    return { ok: true, entitlements: body.entitlements };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Unable to reach entitlements server.',
    };
  }
}
