import {
  BusinessRuleError,
  ConflictError,
  ErrorCodes,
  NotFoundError,
  UnauthorizedError,
  fromMinorUnits,
  toMinorUnits,
} from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { sha256Hex } from '@axiom/security';
import {
  toDisputeDto,
  toPaymentDto,
  toPaymentIntentDto,
  toRefundDto,
  toSettlementDto,
} from './payments.dto.js';
import { verifyWebhookSignature } from './payment-provider.adapter.js';

/**
 * Payments & Settlements Service (AX-080..AX-089).
 * Uses BigInt minor units, durable PostgreSQL idempotency, raw-body HMAC webhook
 * verification, row-locked concurrent refund protection, and transactional outbox hook.
 */
export function createPaymentsService({
  pool,
  paymentsRepo,
  orderRepo,
  returnRepo,
  providerAdapter,
  config,
  auditRecorder,
}) {
  const idempotencyExpiry = () =>
    new Date(Date.now() + (config.IDEMPOTENCY_TTL_SECONDS ?? 86400) * 1000).toISOString();

  return {
    /** AX-080: Initiate payment intent using authoritative order total from PostgreSQL */
    async createPaymentIntent({ tenant, auth, requestId, orderId, idempotencyKey, gateway }) {
      if (!idempotencyKey) {
        throw new BusinessRuleError(
          'Idempotency-Key header is required to create a payment intent',
          ErrorCodes.IDEMPOTENCY_KEY_REQUIRED,
        );
      }

      const operation = `payment_intent:${orderId}`;
      const requestHash = sha256Hex(
        JSON.stringify({ orderId, gateway: gateway || config.PAYMENT_PROVIDER }),
      );

      // Step 1: Validate order & reserve idempotency key inside DB transaction (release lock before gateway call!)
      const prep = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const existingKey = await paymentsRepo.findIdempotency(client, operation, idempotencyKey);
        if (existingKey) {
          if (existingKey.request_hash !== requestHash) {
            throw new ConflictError(
              'Idempotency-Key reused with a different request payload',
              ErrorCodes.IDEMPOTENCY_CONFLICT,
            );
          }
          if (existingKey.status === 'completed' && existingKey.response_ref) {
            const existingIntent = await paymentsRepo.findPaymentIntentById(
              client,
              existingKey.response_ref,
            );
            if (existingIntent) {
              return { replay: true, intent: existingIntent };
            }
          }
          throw new ConflictError(
            'A request with this Idempotency-Key is already in progress',
            ErrorCodes.IDEMPOTENCY_CONFLICT,
          );
        }

        const order = await orderRepo.findOrderById(client, orderId);
        if (!order) {
          throw new NotFoundError('Order not found');
        }
        if (order.status === 'cancelled') {
          throw new ConflictError(
            'Cannot create a payment intent for a cancelled order',
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }

        const idem = await paymentsRepo.createIdempotency(client, {
          operation,
          key: idempotencyKey,
          requestHash,
          expiresAt: idempotencyExpiry(),
        });
        return { replay: false, order, idem };
      });

      if (prep.replay) {
        return toPaymentIntentDto(prep.intent);
      }

      // Step 2: Call provider adapter OUTSIDE held DB locks
      const amount = fromMinorUnits(toMinorUnits(prep.order.total_amount));
      const currency = String(prep.order.currency).trim().toUpperCase();
      const providerRes = await providerAdapter.createIntent({
        amount,
        currency,
        orderId,
      });

      // Step 3: Persist intent + complete idempotency + optional outbox atomically
      const created = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const intent = await paymentsRepo.createPaymentIntent(client, {
          orderId,
          amount,
          currency,
          status: providerRes.status,
          gateway: gateway || providerRes.gateway,
          providerIntentId: providerRes.provider_intent_id,
        });
        await paymentsRepo.completeIdempotency(client, prep.idem.id, intent.id);
        await paymentsRepo.recordOutboxEventIfPresent(client, {
          aggregateType: 'payment_intent',
          aggregateId: intent.id,
          eventType: 'payment_intent.created',
          payload: { order_id: orderId, amount, currency },
        });
        return intent;
      });

      auditRecorder?.record?.({
        action: 'payment_intent.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'payment_intent',
        resource_id: created.id,
        request_id: requestId,
      });
      return toPaymentIntentDto(created);
    },

    /** AX-081: Get payment intent status with attempts and captured payments */
    async getPaymentIntent({ tenant, intentId }) {
      return withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const intent = await paymentsRepo.findPaymentIntentById(client, intentId);
        if (!intent) throw new NotFoundError('Payment intent not found');
        const attempts = await paymentsRepo.listAttemptsByIntent(client, intentId);
        const payments = await paymentsRepo.listPaymentsByIntent(client, intentId);
        return toPaymentIntentDto(intent, attempts, payments);
      });
    },

    /** AX-089: List business payments */
    async listPayments({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (client) =>
        paymentsRepo.listPayments(client, limit),
      );
      return rows.map(toPaymentDto);
    },

    /** AX-082: Read recorded payment */
    async getPayment({ tenant, paymentId }) {
      const row = await withTenantTransaction(pool, tenant.schema_name, (client) =>
        paymentsRepo.findPaymentById(client, paymentId),
      );
      if (!row) throw new NotFoundError('Payment not found');
      return toPaymentDto(row);
    },

    /** AX-083: Request valid refund (durable idempotency + row-locked ceiling guard) */
    async createRefund({ tenant, auth, requestId, paymentId, idempotencyKey, amount, return_id }) {
      if (!idempotencyKey) {
        throw new BusinessRuleError(
          'Idempotency-Key header is required to create a refund',
          ErrorCodes.IDEMPOTENCY_KEY_REQUIRED,
        );
      }
      const operation = `refund:${paymentId}`;
      const requestHash = sha256Hex(
        JSON.stringify({ paymentId, amount, return_id: return_id ?? null }),
      );
      const requestedMinor = toMinorUnits(amount);

      const prep = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const existingKey = await paymentsRepo.findIdempotency(client, operation, idempotencyKey);
        if (existingKey) {
          if (existingKey.request_hash !== requestHash) {
            throw new ConflictError(
              'Idempotency-Key reused with a different refund payload',
              ErrorCodes.IDEMPOTENCY_CONFLICT,
            );
          }
          if (existingKey.status === 'completed' && existingKey.response_ref) {
            const existingRefund = await paymentsRepo.findRefundById(
              client,
              existingKey.response_ref,
            );
            if (existingRefund) return { replay: true, refund: existingRefund };
          }
          throw new ConflictError(
            'A refund with this Idempotency-Key is already in progress',
            ErrorCodes.IDEMPOTENCY_CONFLICT,
          );
        }

        const payment = await paymentsRepo.findPaymentByIdForUpdate(client, paymentId);
        if (!payment) throw new NotFoundError('Payment not found');
        if (!['captured', 'partially_refunded'].includes(payment.status)) {
          throw new ConflictError(
            `Payment in status '${payment.status}' cannot be refunded`,
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }

        if (return_id) {
          const ret = await returnRepo.findReturnById(client, return_id);
          if (!ret || ret.order_id !== payment.order_id) {
            throw new BusinessRuleError('Return record does not match this payment order');
          }
        }

        const existingRefunds = await paymentsRepo.listRefundsByPaymentForUpdate(client, paymentId);
        const alreadyRefundedMinor = existingRefunds.reduce(
          (sum, r) => sum + toMinorUnits(r.amount),
          0n,
        );
        const capturedMinor = toMinorUnits(payment.captured_amount);
        if (alreadyRefundedMinor + requestedMinor > capturedMinor) {
          throw new BusinessRuleError(
            `Refund exceeds refundable balance (${fromMinorUnits(capturedMinor - alreadyRefundedMinor)} remaining)`,
            ErrorCodes.REFUND_LIMIT_EXCEEDED,
          );
        }

        const idem = await paymentsRepo.createIdempotency(client, {
          operation,
          key: idempotencyKey,
          requestHash,
          expiresAt: idempotencyExpiry(),
        });
        return {
          replay: false,
          payment,
          idem,
          totalAfterMinor: alreadyRefundedMinor + requestedMinor,
          capturedMinor,
        };
      });

      if (prep.replay) {
        return toRefundDto(prep.refund);
      }

      // Sandbox provider refund outside DB lock
      const providerRes = await providerAdapter.createRefund({
        amount: fromMinorUnits(requestedMinor),
        paymentId,
      });

      const created = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const refund = await paymentsRepo.createRefund(client, {
          paymentId,
          returnId: return_id ?? null,
          amount: fromMinorUnits(requestedMinor),
          status: providerRes.status,
          providerRefundId: providerRes.provider_refund_id,
          idempotencyKeyId: prep.idem.id,
        });
        const newPaymentStatus =
          prep.totalAfterMinor >= prep.capturedMinor ? 'refunded' : 'partially_refunded';
        await paymentsRepo.updatePaymentStatus(client, paymentId, newPaymentStatus);
        await paymentsRepo.completeIdempotency(client, prep.idem.id, refund.id);
        await paymentsRepo.recordOutboxEventIfPresent(client, {
          aggregateType: 'refund',
          aggregateId: refund.id,
          eventType: 'refund.completed',
          payload: { payment_id: paymentId, amount: fromMinorUnits(requestedMinor) },
        });
        return refund;
      });

      auditRecorder?.record?.({
        action: 'refund.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'refund',
        resource_id: created.id,
        request_id: requestId,
      });
      return toRefundDto(created);
    },

    /** AX-084: Check refund status */
    async getRefund({ tenant, refundId }) {
      const row = await withTenantTransaction(pool, tenant.schema_name, (client) =>
        paymentsRepo.findRefundById(client, refundId),
      );
      if (!row) throw new NotFoundError('Refund not found');
      return toRefundDto(row);
    },

    /** AX-085: Receive signed payment webhook (raw-body HMAC + event deduplication) */
    async handleWebhook({ tenant, provider, rawBody, signatureHeader, body }) {
      if (!verifyWebhookSignature(rawBody, signatureHeader, config.PAYMENT_WEBHOOK_SECRET)) {
        throw new UnauthorizedError(
          'Invalid payment webhook signature',
          ErrorCodes.INVALID_WEBHOOK_SIGNATURE,
        );
      }

      const result = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const dup = await paymentsRepo.findWebhookByProviderEventId(client, body.event_id);
        if (dup) {
          return { accepted: true, duplicate: true, event_id: body.event_id, provider };
        }

        let intentId = null;
        let paymentId = null;

        if (body.event_type === 'payment.succeeded') {
          const providerIntentId = String(body.data.provider_intent_id || '');
          const providerPaymentId = String(body.data.provider_payment_id || '');
          if (!providerIntentId || !providerPaymentId) {
            throw new BusinessRuleError('Missing provider_intent_id or provider_payment_id');
          }
          const intent = await paymentsRepo.findPaymentIntentByProviderIdForUpdate(
            client,
            providerIntentId,
          );
          if (!intent) throw new NotFoundError('Referenced payment intent not found');
          intentId = intent.id;

          const capturedAmount = body.data.amount
            ? fromMinorUnits(toMinorUnits(String(body.data.amount)))
            : fromMinorUnits(toMinorUnits(intent.amount));

          await paymentsRepo.createAttempt(client, {
            intentId: intent.id,
            providerPaymentId,
            status: 'succeeded',
          });
          await paymentsRepo.updatePaymentIntentStatus(client, intent.id, 'succeeded');
          const payment = await paymentsRepo.createPayment(client, {
            intentId: intent.id,
            orderId: intent.order_id,
            providerPaymentId,
            capturedAmount,
            status: 'captured',
          });
          paymentId = payment.id;
          await paymentsRepo.recordOutboxEventIfPresent(client, {
            aggregateType: 'payment',
            aggregateId: payment.id,
            eventType: 'payment.captured',
            payload: { order_id: intent.order_id, captured_amount: capturedAmount },
          });
        } else if (body.event_type === 'payment.failed') {
          const providerIntentId = String(body.data.provider_intent_id || '');
          const intent = providerIntentId
            ? await paymentsRepo.findPaymentIntentByProviderIdForUpdate(client, providerIntentId)
            : null;
          if (intent) {
            intentId = intent.id;
            await paymentsRepo.createAttempt(client, {
              intentId: intent.id,
              providerPaymentId: String(body.data.provider_payment_id || 'failed'),
              status: 'failed',
              failureCode: body.data.failure_code ? String(body.data.failure_code) : null,
            });
            await paymentsRepo.updatePaymentIntentStatus(client, intent.id, 'failed');
          }
        }

        await paymentsRepo.insertWebhookEvent(client, {
          intentId,
          paymentId,
          providerEventId: body.event_id,
          eventType: body.event_type,
          payload: body,
        });

        return {
          accepted: true,
          duplicate: false,
          event_id: body.event_id,
          provider,
          payment_id: paymentId,
        };
      });

      return result;
    },

    /** AX-086: View payment disputes */
    async listDisputes({ tenant, paymentId }) {
      return withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const payment = await paymentsRepo.findPaymentById(client, paymentId);
        if (!payment) throw new NotFoundError('Payment not found');
        const rows = await paymentsRepo.listDisputesByPayment(client, paymentId);
        return rows.map(toDisputeDto);
      });
    },

    /** AX-087: List settlements */
    async listSettlements({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (client) =>
        paymentsRepo.listSettlements(client, limit),
      );
      return rows.map((s) => toSettlementDto(s));
    },

    /** AX-088: Review settlement breakdown */
    async getSettlement({ tenant, settlementId }) {
      return withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const settlement = await paymentsRepo.findSettlementById(client, settlementId);
        if (!settlement) throw new NotFoundError('Settlement not found');
        const items = await paymentsRepo.listSettlementItems(client, settlementId);
        return toSettlementDto(settlement, items);
      });
    },
  };
}
