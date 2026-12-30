export function createPaymentsRepository() {
  return {
    // Idempotency
    async findIdempotency(client, operation, key) {
      const res = await client.query(
        `SELECT id, operation, idempotency_key, request_hash, status, response_ref, expires_at
         FROM idempotency_records
         WHERE operation = $1 AND idempotency_key = $2
         FOR UPDATE`,
        [operation, key],
      );
      return res.rows[0] || null;
    },
    async createIdempotency(client, { operation, key, requestHash, expiresAt }) {
      const res = await client.query(
        `INSERT INTO idempotency_records (operation, idempotency_key, request_hash, status, response_ref, expires_at)
         VALUES ($1, $2, $3, 'in_progress', NULL, $4::timestamptz)
         RETURNING id, operation, idempotency_key, request_hash, status, response_ref, expires_at`,
        [operation, key, requestHash, expiresAt],
      );
      return res.rows[0];
    },
    async completeIdempotency(client, id, responseRef) {
      await client.query(
        `UPDATE idempotency_records SET status = 'completed', response_ref = $2 WHERE id = $1`,
        [id, responseRef],
      );
    },

    // Transactional outbox hook (writes atomically only when Phase 9 outbox_events table exists)
    async recordOutboxEventIfPresent(client, { aggregateType, aggregateId, eventType, payload }) {
      const reg = await client.query(
        `SELECT to_regclass(format('%I.outbox_events', current_schema())) AS tbl`,
      );
      if (!reg.rows[0]?.tbl) return false;
      await client.query(
        `INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, payload, published_at)
         VALUES ($1, $2, $3, $4::jsonb, NULL)`,
        [aggregateType, aggregateId, eventType, JSON.stringify(payload)],
      );
      return true;
    },

    // Payment Intents & Attempts
    async createPaymentIntent(
      client,
      { orderId, amount, currency, status, gateway, providerIntentId },
    ) {
      const res = await client.query(
        `INSERT INTO payment_intents (order_id, amount, currency, status, gateway, provider_intent_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, order_id, amount, currency, status, gateway, provider_intent_id`,
        [orderId, amount, currency, status, gateway, providerIntentId],
      );
      return res.rows[0];
    },
    async findPaymentIntentById(client, intentId) {
      const res = await client.query(
        `SELECT id, order_id, amount, currency, status, gateway, provider_intent_id
         FROM payment_intents WHERE id = $1 LIMIT 1`,
        [intentId],
      );
      return res.rows[0] || null;
    },
    async findPaymentIntentByProviderIdForUpdate(client, providerIntentId) {
      const res = await client.query(
        `SELECT id, order_id, amount, currency, status, gateway, provider_intent_id
         FROM payment_intents WHERE provider_intent_id = $1 FOR UPDATE`,
        [providerIntentId],
      );
      return res.rows[0] || null;
    },
    async updatePaymentIntentStatus(client, intentId, status) {
      const res = await client.query(
        `UPDATE payment_intents SET status = $2 WHERE id = $1
         RETURNING id, order_id, amount, currency, status, gateway, provider_intent_id`,
        [intentId, status],
      );
      return res.rows[0] || null;
    },
    async listAttemptsByIntent(client, intentId) {
      const res = await client.query(
        `SELECT id, payment_intent_id, provider_payment_id, status, failure_code, attempted_at
         FROM payment_attempts WHERE payment_intent_id = $1 ORDER BY attempted_at DESC`,
        [intentId],
      );
      return res.rows;
    },
    async createAttempt(client, { intentId, providerPaymentId, status, failureCode = null }) {
      const res = await client.query(
        `INSERT INTO payment_attempts (payment_intent_id, provider_payment_id, status, failure_code, attempted_at)
         VALUES ($1, $2, $3, $4, now())
         RETURNING id, payment_intent_id, provider_payment_id, status, failure_code, attempted_at`,
        [intentId, providerPaymentId, status, failureCode],
      );
      return res.rows[0];
    },

    // Payments
    async listPayments(client, limit) {
      const res = await client.query(
        `SELECT id, payment_intent_id, order_id, provider_payment_id, captured_amount, status
         FROM payments ORDER BY id ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async listPaymentsByIntent(client, intentId) {
      const res = await client.query(
        `SELECT id, payment_intent_id, order_id, provider_payment_id, captured_amount, status
         FROM payments WHERE payment_intent_id = $1`,
        [intentId],
      );
      return res.rows;
    },
    async findPaymentById(client, paymentId) {
      const res = await client.query(
        `SELECT id, payment_intent_id, order_id, provider_payment_id, captured_amount, status
         FROM payments WHERE id = $1 LIMIT 1`,
        [paymentId],
      );
      return res.rows[0] || null;
    },
    async findPaymentByIdForUpdate(client, paymentId) {
      const res = await client.query(
        `SELECT id, payment_intent_id, order_id, provider_payment_id, captured_amount, status
         FROM payments WHERE id = $1 FOR UPDATE`,
        [paymentId],
      );
      return res.rows[0] || null;
    },
    async createPayment(client, { intentId, orderId, providerPaymentId, capturedAmount, status }) {
      const res = await client.query(
        `INSERT INTO payments (payment_intent_id, order_id, provider_payment_id, captured_amount, status)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, payment_intent_id, order_id, provider_payment_id, captured_amount, status`,
        [intentId, orderId, providerPaymentId, capturedAmount, status],
      );
      return res.rows[0];
    },
    async updatePaymentStatus(client, paymentId, status) {
      const res = await client.query(
        `UPDATE payments SET status = $2 WHERE id = $1
         RETURNING id, payment_intent_id, order_id, provider_payment_id, captured_amount, status`,
        [paymentId, status],
      );
      return res.rows[0] || null;
    },

    // Refunds
    async findRefundById(client, refundId) {
      const res = await client.query(
        `SELECT id, payment_id, return_id, amount, status, provider_refund_id, idempotency_key_id
         FROM refunds WHERE id = $1 LIMIT 1`,
        [refundId],
      );
      return res.rows[0] || null;
    },
    async listRefundsByPaymentForUpdate(client, paymentId) {
      const res = await client.query(
        `SELECT id, payment_id, return_id, amount, status, provider_refund_id, idempotency_key_id
         FROM refunds WHERE payment_id = $1 AND status <> 'failed'
         FOR UPDATE`,
        [paymentId],
      );
      return res.rows;
    },
    async createRefund(
      client,
      { paymentId, returnId, amount, status, providerRefundId, idempotencyKeyId },
    ) {
      const res = await client.query(
        `INSERT INTO refunds (payment_id, return_id, amount, status, provider_refund_id, idempotency_key_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, payment_id, return_id, amount, status, provider_refund_id, idempotency_key_id`,
        [
          paymentId,
          returnId ?? null,
          amount,
          status,
          providerRefundId ?? null,
          idempotencyKeyId ?? null,
        ],
      );
      return res.rows[0];
    },

    // Webhook events
    async findWebhookByProviderEventId(client, providerEventId) {
      const res = await client.query(
        `SELECT id, provider_event_id, processed_at
         FROM payment_webhook_events WHERE provider_event_id = $1 LIMIT 1`,
        [providerEventId],
      );
      return res.rows[0] || null;
    },
    async insertWebhookEvent(client, { intentId, paymentId, providerEventId, eventType, payload }) {
      const res = await client.query(
        `INSERT INTO payment_webhook_events (payment_intent_id, payment_id, provider_event_id, event_type, payload, processed_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, now())
         RETURNING id, provider_event_id, event_type, processed_at`,
        [intentId ?? null, paymentId ?? null, providerEventId, eventType, JSON.stringify(payload)],
      );
      return res.rows[0];
    },

    // Disputes & Settlements
    async listDisputesByPayment(client, paymentId) {
      const res = await client.query(
        `SELECT id, payment_id, provider_dispute_id, amount, status
         FROM payment_disputes WHERE payment_id = $1 ORDER BY id ASC`,
        [paymentId],
      );
      return res.rows;
    },
    async listSettlements(client, limit) {
      const res = await client.query(
        `SELECT id, gateway, provider_settlement_id, net_amount, currency, settled_at
         FROM settlements ORDER BY settled_at DESC NULLS LAST, id ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async findSettlementById(client, settlementId) {
      const res = await client.query(
        `SELECT id, gateway, provider_settlement_id, net_amount, currency, settled_at
         FROM settlements WHERE id = $1 LIMIT 1`,
        [settlementId],
      );
      return res.rows[0] || null;
    },
    async listSettlementItems(client, settlementId) {
      const res = await client.query(
        `SELECT id, settlement_id, payment_id, refund_id, gross_amount, fee_amount, net_amount
         FROM settlement_items WHERE settlement_id = $1 ORDER BY id ASC`,
        [settlementId],
      );
      return res.rows;
    },
  };
}
