export const SUPPORT_EMAIL = 'support@afromaster.studio';

function getConfiguredWhatsAppDigits(): string {
  const raw =
    (typeof process !== 'undefined' && process.env?.VITE_WHATSAPP_SUPPORT_NUMBER) ||
    (typeof window !== 'undefined' &&
      (window as unknown as { __AFROMASTER_WHATSAPP__?: string }).__AFROMASTER_WHATSAPP__) ||
    '';
  return String(raw).replace(/\D/g, '');
}

/**
 * Builds a clean WhatsApp support deep-link with pre-filled context (order/pack/track).
 * Uses VITE_WHATSAPP_SUPPORT_NUMBER (e.g. 2348012345678) when set, or opens WhatsApp composer with prefilled message.
 */
export function buildWhatsAppSupportUrl(context?: string): string {
  const message = context
    ? `Hi Afromaster Support, I need help with ${context}.`
    : 'Hi Afromaster Support, I need help with my mastering credits or download.';
  const digits = getConfiguredWhatsAppDigits();
  const base = digits ? `https://wa.me/${digits}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(message)}`;
}
