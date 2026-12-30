import { createHmac, randomUUID } from 'node:crypto';
import { safeEqual } from '@axiom/security';

/**
 * Compute HMAC-SHA256 hex signature over exact raw body bytes.
 * @param {Buffer | string} rawBody
 * @param {string} secret
 */
export function signWebhookPayload(rawBody, secret) {
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}

/**
 * Verify incoming payment webhook signature over exact raw request body bytes.
 * Never trusts parsed JSON re-serialization.
 * @param {Buffer | string | undefined} rawBody
 * @param {string | undefined} signatureHeader
 * @param {string} secret
 * @returns {boolean}
 */
export function verifyWebhookSignature(rawBody, signatureHeader, secret) {
  if (!rawBody || !signatureHeader || !secret) return false;
  const expected = signWebhookPayload(rawBody, secret);
  const provided = String(signatureHeader)
    .replace(/^sha256=/, '')
    .trim();
  return safeEqual(expected, provided);
}

/**
 * Sandbox payment gateway adapter (DEC-017).
 * NEVER initiates real charges or refunds against external live payment rails.
 */
export function createSandboxPaymentAdapter({ provider = 'sandbox' } = {}) {
  return {
    provider,
    isSandbox: true,
    async createIntent({ amount, currency, orderId }) {
      return {
        gateway: provider,
        provider_intent_id: `pi_sbx_${orderId.slice(0, 8)}_${randomUUID().slice(0, 8)}`,
        status: 'requires_payment',
        amount,
        currency,
      };
    },
    async createRefund({ amount, paymentId }) {
      return {
        provider_refund_id: `rfnd_sbx_${paymentId.slice(0, 8)}_${randomUUID().slice(0, 8)}`,
        status: 'succeeded',
        amount,
      };
    },
  };
}
