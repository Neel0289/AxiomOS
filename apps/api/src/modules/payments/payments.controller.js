import { okEnvelope } from '@axiom/contracts';

export function createPaymentsController(paymentsService) {
  return {
    createIntent: async (req, res) => {
      const idempotencyKey = req.headers['idempotency-key'];
      const data = await paymentsService.createPaymentIntent({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        orderId: req.validatedParams.orderId,
        idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '',
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    getIntent: async (req, res) => {
      const data = await paymentsService.getPaymentIntent({
        tenant: req.tenant,
        intentId: req.validatedParams.intentId,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    listPayments: async (req, res) => {
      const data = await paymentsService.listPayments({
        tenant: req.tenant,
        limit: req.validatedQuery?.limit ?? 50,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    getPayment: async (req, res) => {
      const data = await paymentsService.getPayment({
        tenant: req.tenant,
        paymentId: req.validatedParams.paymentId,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    createRefund: async (req, res) => {
      const idempotencyKey = req.headers['idempotency-key'];
      const data = await paymentsService.createRefund({
        tenant: req.tenant,
        auth: req.auth,
        requestId: req.requestId,
        paymentId: req.validatedParams.paymentId,
        idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey.trim() : '',
        ...req.validatedBody,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    getRefund: async (req, res) => {
      const data = await paymentsService.getRefund({
        tenant: req.tenant,
        refundId: req.validatedParams.refundId,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    handleWebhook: async (req, res) => {
      const data = await paymentsService.handleWebhook({
        tenant: req.tenant,
        provider: req.validatedParams.provider,
        rawBody: req.rawBody,
        signatureHeader: req.headers['x-webhook-signature'],
        body: req.validatedBody,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    listDisputes: async (req, res) => {
      const data = await paymentsService.listDisputes({
        tenant: req.tenant,
        paymentId: req.validatedParams.paymentId,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    listSettlements: async (req, res) => {
      const data = await paymentsService.listSettlements({
        tenant: req.tenant,
        limit: req.validatedQuery?.limit ?? 50,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    getSettlement: async (req, res) => {
      const data = await paymentsService.getSettlement({
        tenant: req.tenant,
        settlementId: req.validatedParams.settlementId,
      });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
  };
}
