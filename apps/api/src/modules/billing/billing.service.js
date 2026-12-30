import { randomUUID } from 'node:crypto';
import {
  BusinessRuleError,
  ConflictError,
  ErrorCodes,
  NotFoundError,
  fromMinorUnits,
  toMinorUnits,
} from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { toCreditNoteDto, toInvoiceDto, toReconRunDto, toSupplierBillDto } from './billing.dto.js';

/**
 * Billing & Reconciliation Service (AX-117..AX-131).
 */
export function createBillingService({
  pool,
  billingRepo,
  orderRepo,
  paymentsRepo,
  supplierRepo,
  auditRecorder,
}) {
  return {
    /** AX-117: Issue immutable invoice from authoritative order lines */
    async issueOrderInvoice({ tenant, auth, requestId, orderId, invoice_number, due_at }) {
      const dto = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const order = await orderRepo.findOrderByIdForUpdate(c, orderId);
        if (!order) throw new NotFoundError('Order not found');
        if (order.status === 'cancelled') {
          throw new ConflictError(
            'Cannot issue invoice for a cancelled order',
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }
        const existing = await billingRepo.findInvoiceByOrderId(c, orderId);
        if (existing) {
          throw new ConflictError(
            `Invoice ${existing.invoice_number} already issued for this order`,
          );
        }

        const orderItems = await orderRepo.listOrderItems(c, [orderId]);
        const invNumber =
          invoice_number ||
          `INV-${new Date().getUTCFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;

        const invoice = await billingRepo.createInvoice(c, {
          customerId: order.customer_id,
          orderId: order.id,
          invoiceNumber: invNumber,
          dueAt: due_at ?? null,
          total: fromMinorUnits(toMinorUnits(order.total_amount)),
        });
        const items = [];
        for (const oi of orderItems) {
          const lineTotalMinor =
            toMinorUnits(oi.unit_price) * BigInt(oi.quantity) + toMinorUnits(oi.tax_amount);
          items.push(
            await billingRepo.createInvoiceItem(c, {
              invoiceId: invoice.id,
              orderItemId: oi.id,
              description: `Order item ${oi.variant_id.slice(0, 8)}`,
              quantity: oi.quantity,
              amount: fromMinorUnits(lineTotalMinor),
            }),
          );
        }
        return toInvoiceDto(invoice, items, []);
      });
      auditRecorder?.record?.({
        action: 'invoice.issued',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'invoice',
        resource_id: dto.id,
        request_id: requestId,
      });
      return dto;
    },

    /** AX-118: List invoices */
    async listInvoices({ tenant, limit = 50 }) {
      return withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const rows = await billingRepo.listInvoices(c, limit);
        const items = await billingRepo.listInvoiceItems(
          c,
          rows.map((r) => r.id),
        );
        const byInv = new Map();
        for (const i of items) {
          if (!byInv.has(i.invoice_id)) byInv.set(i.invoice_id, []);
          byInv.get(i.invoice_id).push(i);
        }
        return rows.map((inv) => toInvoiceDto(inv, byInv.get(inv.id) || []));
      });
    },

    /** AX-119: Read invoice, items & payment allocations */
    async getInvoice({ tenant, invoiceId }) {
      return withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const inv = await billingRepo.findInvoiceById(c, invoiceId);
        if (!inv) throw new NotFoundError('Invoice not found');
        const items = await billingRepo.listInvoiceItems(c, [invoiceId]);
        const payments = await billingRepo.listInvoicePayments(c, invoiceId);
        return toInvoiceDto(inv, items, payments);
      });
    },

    /** AX-120: Download/inspect invoice document metadata (J15 generates PDF in storage) */
    async getInvoiceDocument({ tenant, invoiceId }) {
      return withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const inv = await billingRepo.findInvoiceById(c, invoiceId);
        if (!inv) throw new NotFoundError('Invoice not found');
        const doc = await billingRepo.findDocumentByInvoiceId(c, invoiceId);
        if (!doc) {
          return {
            invoice_id: invoiceId,
            invoice_number: inv.invoice_number,
            status: 'pending_generation',
            storage_key: null,
            mime_type: null,
            sha256: null,
          };
        }
        return {
          id: doc.id,
          invoice_id: invoiceId,
          status: 'available',
          storage_key: doc.storage_key,
          mime_type: doc.mime_type,
          sha256: doc.sha256,
        };
      });
    },

    /** AX-121: Allocate captured payment to invoice (exact BigInt bounds checks) */
    async allocateInvoicePayment({ tenant, auth, requestId, invoiceId, payment_id, amount }) {
      const requestedMinor = toMinorUnits(amount);
      const allocation = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const inv = await billingRepo.findInvoiceByIdForUpdate(c, invoiceId);
        if (!inv) throw new NotFoundError('Invoice not found');
        if (['void', 'paid'].includes(inv.status)) {
          throw new ConflictError(
            `Invoice in status '${inv.status}' cannot receive allocations`,
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }

        const payment = await paymentsRepo.findPaymentByIdForUpdate(c, payment_id);
        if (!payment || !['captured', 'partially_refunded'].includes(payment.status)) {
          throw new BusinessRuleError('Captured payment not found');
        }

        const existingAllocs = await billingRepo.listInvoicePayments(c, invoiceId);
        const creditNotes = await billingRepo.listCreditNotesByInvoice(c, invoiceId);
        const paidMinor = existingAllocs.reduce((s, a) => s + toMinorUnits(a.amount), 0n);
        const creditedMinor = creditNotes.reduce((s, cn) => s + toMinorUnits(cn.amount), 0n);
        const remainingInvoiceMinor = toMinorUnits(inv.total) - paidMinor - creditedMinor;
        if (requestedMinor > remainingInvoiceMinor) {
          throw new BusinessRuleError(
            `Allocation exceeds remaining invoice balance (${fromMinorUnits(remainingInvoiceMinor)})`,
            ErrorCodes.ALLOCATION_EXCEEDS_BALANCE,
          );
        }

        const alreadyAllocatedFromPayment = toMinorUnits(
          await billingRepo.sumAllocatedForPayment(c, payment_id),
        );
        const unallocatedPaymentMinor =
          toMinorUnits(payment.captured_amount) - alreadyAllocatedFromPayment;
        if (requestedMinor > unallocatedPaymentMinor) {
          throw new BusinessRuleError(
            `Allocation exceeds unallocated payment amount (${fromMinorUnits(unallocatedPaymentMinor)})`,
            ErrorCodes.ALLOCATION_EXCEEDS_BALANCE,
          );
        }

        const created = await billingRepo.createInvoicePayment(c, {
          invoiceId,
          paymentId: payment_id,
          amount: fromMinorUnits(requestedMinor),
        });
        const newStatus =
          paidMinor + requestedMinor + creditedMinor >= toMinorUnits(inv.total)
            ? 'paid'
            : 'partially_paid';
        await billingRepo.updateInvoiceStatus(c, invoiceId, newStatus);
        return created;
      });
      auditRecorder?.record?.({
        action: 'invoice_payment.allocated',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'invoice_payment',
        resource_id: allocation.id,
        request_id: requestId,
      });
      return {
        id: allocation.id,
        invoice_id: allocation.invoice_id,
        payment_id: allocation.payment_id,
        amount: fromMinorUnits(toMinorUnits(allocation.amount)),
      };
    },

    /**
     * AX-122: Issue credit note (distinct from refund — `refund_id` is OPTIONAL!).
     */
    async issueCreditNote({ tenant, auth, requestId, invoiceId, amount, refund_id }) {
      const requestedMinor = toMinorUnits(amount);
      const cn = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const inv = await billingRepo.findInvoiceByIdForUpdate(c, invoiceId);
        if (!inv) throw new NotFoundError('Invoice not found');
        if (inv.status === 'void') {
          throw new ConflictError(
            'Cannot credit a void invoice',
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }
        const existingCredits = await billingRepo.listCreditNotesByInvoice(c, invoiceId);
        const creditedMinor = existingCredits.reduce((s, x) => s + toMinorUnits(x.amount), 0n);
        const remainingMinor = toMinorUnits(inv.total) - creditedMinor;
        if (requestedMinor > remainingMinor) {
          throw new BusinessRuleError(
            `Credit note exceeds creditable invoice amount (${fromMinorUnits(remainingMinor)})`,
            ErrorCodes.CREDIT_LIMIT_EXCEEDED,
          );
        }
        if (refund_id) {
          const rf = await paymentsRepo.findRefundById(c, refund_id);
          if (!rf) throw new BusinessRuleError('Referenced refund not found');
        }
        const created = await billingRepo.createCreditNote(c, {
          invoiceId,
          refundId: refund_id ?? null,
          amount: fromMinorUnits(requestedMinor),
        });
        if (creditedMinor + requestedMinor >= toMinorUnits(inv.total)) {
          await billingRepo.updateInvoiceStatus(c, invoiceId, 'credited');
        }
        return created;
      });
      auditRecorder?.record?.({
        action: 'credit_note.issued',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'credit_note',
        resource_id: cn.id,
        request_id: requestId,
      });
      return toCreditNoteDto(cn);
    },

    // --- Supplier Bills (AX-123..AX-126) ---
    async listSupplierBills({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        billingRepo.listSupplierBills(c, limit),
      );
      return rows.map((r) => toSupplierBillDto(r));
    },
    async createSupplierBill({
      tenant,
      supplier_id,
      purchase_order_id,
      bill_number,
      due_at,
      amount,
    }) {
      const created = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const sup = await supplierRepo.findById(c, supplier_id);
        if (!sup) throw new BusinessRuleError('Supplier not found');
        return billingRepo.createSupplierBill(c, {
          supplierId: supplier_id,
          purchaseOrderId: purchase_order_id ?? null,
          billNumber: bill_number,
          dueAt: due_at,
          amount,
        });
      });
      return toSupplierBillDto(created);
    },
    async getSupplierBill({ tenant, billId }) {
      return withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const bill = await billingRepo.findSupplierBillById(c, billId);
        if (!bill) throw new NotFoundError('Supplier bill not found');
        const payments = await billingRepo.listSupplierBillPayments(c, billId);
        return toSupplierBillDto(bill, payments);
      });
    },
    async allocateSupplierBillPayment({ tenant, billId, bank_transaction_id, amount }) {
      const requestedMinor = toMinorUnits(amount);
      return withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const bill = await billingRepo.findSupplierBillByIdForUpdate(c, billId);
        if (!bill) throw new NotFoundError('Supplier bill not found');
        if (['paid', 'void'].includes(bill.status)) {
          throw new ConflictError(
            `Supplier bill in status '${bill.status}' cannot receive payments`,
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }
        const existing = await billingRepo.listSupplierBillPayments(c, billId);
        const paidMinor = existing.reduce((s, p) => s + toMinorUnits(p.amount), 0n);
        const remainingMinor = toMinorUnits(bill.amount) - paidMinor;
        if (requestedMinor > remainingMinor) {
          throw new BusinessRuleError(
            `Payment exceeds remaining bill balance (${fromMinorUnits(remainingMinor)})`,
            ErrorCodes.ALLOCATION_EXCEEDS_BALANCE,
          );
        }
        const created = await billingRepo.createSupplierBillPayment(c, {
          billId,
          bankTransactionId: bank_transaction_id ?? null,
          amount: fromMinorUnits(requestedMinor),
        });
        await billingRepo.updateSupplierBillStatus(
          c,
          billId,
          paidMinor + requestedMinor >= toMinorUnits(bill.amount) ? 'paid' : 'partially_paid',
        );
        return {
          id: created.id,
          supplier_bill_id: created.supplier_bill_id,
          bank_transaction_id: created.bank_transaction_id ?? null,
          amount: fromMinorUnits(toMinorUnits(created.amount)),
          paid_at: created.paid_at,
        };
      });
    },

    // --- Reconciliation (AX-127..AX-131) ---
    async requestReconciliationRun({ tenant, auth, requestId, source }) {
      const run = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        billingRepo.createReconRun(c, { source }),
      );
      auditRecorder?.record?.({
        action: 'reconciliation_run.requested',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'reconciliation_run',
        resource_id: run.id,
        request_id: requestId,
      });
      return toReconRunDto(run);
    },
    async listReconciliationRuns({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (c) =>
        billingRepo.listReconRuns(c, limit),
      );
      return rows.map((r) => toReconRunDto(r));
    },
    async getReconciliationRun({ tenant, runId }) {
      return withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const run = await billingRepo.findReconRunById(c, runId);
        if (!run) throw new NotFoundError('Reconciliation run not found');
        const matches = await billingRepo.listReconMatches(c, runId);
        const exceptions = await billingRepo.listReconExceptions(c, { runId });
        return toReconRunDto(run, matches, exceptions);
      });
    },
    async listReconciliationExceptions({ tenant, limit = 100 }) {
      return withTenantTransaction(pool, tenant.schema_name, (c) =>
        billingRepo.listReconExceptions(c, { status: 'open', limit }),
      );
    },
    async resolveReconciliationException({ tenant, auth, requestId, exceptionId, status }) {
      const updated = await withTenantTransaction(pool, tenant.schema_name, async (c) => {
        const ex = await billingRepo.findReconExceptionByIdForUpdate(c, exceptionId);
        if (!ex) throw new NotFoundError('Reconciliation exception not found');
        if (['resolved', 'ignored'].includes(ex.status)) {
          throw new ConflictError(
            'Reconciliation exception is already closed',
            ErrorCodes.INVALID_STATE_TRANSITION,
          );
        }
        return billingRepo.resolveReconException(c, exceptionId, status);
      });
      auditRecorder?.record?.({
        action: 'reconciliation_exception.resolved',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'reconciliation_exception',
        resource_id: updated.id,
        request_id: requestId,
      });
      return updated;
    },
  };
}
