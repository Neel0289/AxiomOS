import { okEnvelope } from '@axiom/contracts';

export function createBillingController(billingService) {
  return {
    issueInvoice: async (req, res) =>
      res
        .status(201)
        .json(
          okEnvelope(
            await billingService.issueOrderInvoice({
              tenant: req.tenant,
              auth: req.auth,
              requestId: req.requestId,
              orderId: req.validatedParams.orderId,
              ...req.validatedBody,
            }),
            req.requestId,
          ),
        ),
    listInvoices: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await billingService.listInvoices({
              tenant: req.tenant,
              limit: req.validatedQuery?.limit,
            }),
            req.requestId,
          ),
        ),
    getInvoice: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await billingService.getInvoice({
              tenant: req.tenant,
              invoiceId: req.validatedParams.invoiceId,
            }),
            req.requestId,
          ),
        ),
    getInvoiceDocument: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await billingService.getInvoiceDocument({
              tenant: req.tenant,
              invoiceId: req.validatedParams.invoiceId,
            }),
            req.requestId,
          ),
        ),
    allocateInvoicePayment: async (req, res) =>
      res
        .status(201)
        .json(
          okEnvelope(
            await billingService.allocateInvoicePayment({
              tenant: req.tenant,
              auth: req.auth,
              requestId: req.requestId,
              invoiceId: req.validatedParams.invoiceId,
              ...req.validatedBody,
            }),
            req.requestId,
          ),
        ),
    issueCreditNote: async (req, res) =>
      res
        .status(201)
        .json(
          okEnvelope(
            await billingService.issueCreditNote({
              tenant: req.tenant,
              auth: req.auth,
              requestId: req.requestId,
              invoiceId: req.validatedParams.invoiceId,
              ...req.validatedBody,
            }),
            req.requestId,
          ),
        ),

    listSupplierBills: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await billingService.listSupplierBills({
              tenant: req.tenant,
              limit: req.validatedQuery?.limit,
            }),
            req.requestId,
          ),
        ),
    createSupplierBill: async (req, res) =>
      res
        .status(201)
        .json(
          okEnvelope(
            await billingService.createSupplierBill({ tenant: req.tenant, ...req.validatedBody }),
            req.requestId,
          ),
        ),
    getSupplierBill: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await billingService.getSupplierBill({
              tenant: req.tenant,
              billId: req.validatedParams.billId,
            }),
            req.requestId,
          ),
        ),
    allocateSupplierBillPayment: async (req, res) =>
      res
        .status(201)
        .json(
          okEnvelope(
            await billingService.allocateSupplierBillPayment({
              tenant: req.tenant,
              billId: req.validatedParams.billId,
              ...req.validatedBody,
            }),
            req.requestId,
          ),
        ),

    requestReconRun: async (req, res) =>
      res
        .status(202)
        .json(
          okEnvelope(
            await billingService.requestReconciliationRun({
              tenant: req.tenant,
              auth: req.auth,
              requestId: req.requestId,
              ...req.validatedBody,
            }),
            req.requestId,
          ),
        ),
    listReconRuns: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await billingService.listReconciliationRuns({
              tenant: req.tenant,
              limit: req.validatedQuery?.limit,
            }),
            req.requestId,
          ),
        ),
    getReconRun: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await billingService.getReconciliationRun({
              tenant: req.tenant,
              runId: req.validatedParams.runId,
            }),
            req.requestId,
          ),
        ),
    listReconExceptions: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await billingService.listReconciliationExceptions({
              tenant: req.tenant,
              limit: req.validatedQuery?.limit,
            }),
            req.requestId,
          ),
        ),
    resolveReconException: async (req, res) =>
      res
        .status(200)
        .json(
          okEnvelope(
            await billingService.resolveReconciliationException({
              tenant: req.tenant,
              auth: req.auth,
              requestId: req.requestId,
              exceptionId: req.validatedParams.exceptionId,
              ...req.validatedBody,
            }),
            req.requestId,
          ),
        ),
  };
}
