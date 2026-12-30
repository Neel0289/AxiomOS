import { Router } from 'express';
import { ProvisionalPermissions, paginationQuerySchema } from '@axiom/contracts';
import { requireTenantPermission } from '../../middleware/authorize.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { orderIdParamSchema } from '../orders/orders/order.schema.js';
import {
  allocateInvoicePaymentSchema,
  allocateSupplierBillPaymentSchema,
  billIdParamSchema,
  createCreditNoteSchema,
  createInvoiceSchema,
  createReconciliationRunSchema,
  createSupplierBillSchema,
  exceptionIdParamSchema,
  invoiceIdParamSchema,
  resolveExceptionSchema,
  runIdParamSchema,
} from './billing.schema.js';

/**
 * Mounts all 15 Phase 8 Billing & Reconciliation endpoints (AX-117 through AX-131) under `/api/v1`.
 */
export function createBillingRouter({ authenticate, resolveTenant, controller }) {
  const router = Router();
  const read = requireTenantPermission(ProvisionalPermissions.BILLING_READ);
  const write = requireTenantPermission(ProvisionalPermissions.BILLING_WRITE);
  const recon = requireTenantPermission(ProvisionalPermissions.RECONCILIATION_RUN);

  // Invoices (AX-117..AX-122)
  router.post(
    '/orders/:orderId/invoices',
    authenticate,
    resolveTenant,
    write,
    validateRequest({ params: orderIdParamSchema, body: createInvoiceSchema }),
    controller.issueInvoice,
  );
  router.get(
    '/invoices',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ query: paginationQuerySchema }),
    controller.listInvoices,
  );
  router.get(
    '/invoices/:invoiceId',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ params: invoiceIdParamSchema }),
    controller.getInvoice,
  );
  router.get(
    '/invoices/:invoiceId/document',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ params: invoiceIdParamSchema }),
    controller.getInvoiceDocument,
  );
  router.post(
    '/invoices/:invoiceId/payments',
    authenticate,
    resolveTenant,
    write,
    validateRequest({ params: invoiceIdParamSchema, body: allocateInvoicePaymentSchema }),
    controller.allocateInvoicePayment,
  );
  router.post(
    '/invoices/:invoiceId/credit-notes',
    authenticate,
    resolveTenant,
    write,
    validateRequest({ params: invoiceIdParamSchema, body: createCreditNoteSchema }),
    controller.issueCreditNote,
  );

  // Supplier Bills (AX-123..AX-126)
  router.get(
    '/supplier-bills',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ query: paginationQuerySchema }),
    controller.listSupplierBills,
  );
  router.post(
    '/supplier-bills',
    authenticate,
    resolveTenant,
    write,
    validateRequest({ body: createSupplierBillSchema }),
    controller.createSupplierBill,
  );
  router.get(
    '/supplier-bills/:billId',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ params: billIdParamSchema }),
    controller.getSupplierBill,
  );
  router.post(
    '/supplier-bills/:billId/payments',
    authenticate,
    resolveTenant,
    write,
    validateRequest({ params: billIdParamSchema, body: allocateSupplierBillPaymentSchema }),
    controller.allocateSupplierBillPayment,
  );

  // Reconciliation (AX-127..AX-131)
  router.post(
    '/reconciliation-runs',
    authenticate,
    resolveTenant,
    recon,
    validateRequest({ body: createReconciliationRunSchema }),
    controller.requestReconRun,
  );
  router.get(
    '/reconciliation-runs',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ query: paginationQuerySchema }),
    controller.listReconRuns,
  );
  router.get(
    '/reconciliation-runs/:runId',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ params: runIdParamSchema }),
    controller.getReconRun,
  );
  router.get(
    '/reconciliation-exceptions',
    authenticate,
    resolveTenant,
    read,
    validateRequest({ query: paginationQuerySchema }),
    controller.listReconExceptions,
  );
  router.post(
    '/reconciliation-exceptions/:exceptionId/resolve',
    authenticate,
    resolveTenant,
    recon,
    validateRequest({ params: exceptionIdParamSchema, body: resolveExceptionSchema }),
    controller.resolveReconException,
  );

  return router;
}
