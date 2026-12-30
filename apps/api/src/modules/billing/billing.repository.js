export function createBillingRepository() {
  return {
    // Invoices
    async listInvoices(client, limit) {
      const res = await client.query(
        `SELECT id, customer_id, order_id, invoice_number, status, issued_at, due_at, total
         FROM invoices ORDER BY issued_at DESC, id ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async findInvoiceById(client, id) {
      const res = await client.query(
        `SELECT id, customer_id, order_id, invoice_number, status, issued_at, due_at, total
         FROM invoices WHERE id = $1 LIMIT 1`,
        [id],
      );
      return res.rows[0] || null;
    },
    async findInvoiceByIdForUpdate(client, id) {
      const res = await client.query(
        `SELECT id, customer_id, order_id, invoice_number, status, issued_at, due_at, total
         FROM invoices WHERE id = $1 FOR UPDATE`,
        [id],
      );
      return res.rows[0] || null;
    },
    async findInvoiceByOrderId(client, orderId) {
      const res = await client.query(
        `SELECT id, invoice_number FROM invoices WHERE order_id = $1 AND status <> 'void' LIMIT 1`,
        [orderId],
      );
      return res.rows[0] || null;
    },
    async createInvoice(client, { customerId, orderId, invoiceNumber, dueAt, total }) {
      const res = await client.query(
        `INSERT INTO invoices (customer_id, order_id, invoice_number, status, issued_at, due_at, total)
         VALUES ($1, $2, $3, 'issued', now(), $4::timestamptz, $5)
         RETURNING id, customer_id, order_id, invoice_number, status, issued_at, due_at, total`,
        [customerId, orderId, invoiceNumber, dueAt ?? null, total],
      );
      return res.rows[0];
    },
    async updateInvoiceStatus(client, id, status) {
      const res = await client.query(
        `UPDATE invoices SET status = $2 WHERE id = $1
         RETURNING id, customer_id, order_id, invoice_number, status, issued_at, due_at, total`,
        [id, status],
      );
      return res.rows[0] || null;
    },
    async createInvoiceItem(client, { invoiceId, orderItemId, description, quantity, amount }) {
      const res = await client.query(
        `INSERT INTO invoice_items (invoice_id, order_item_id, description, quantity, amount)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, invoice_id, order_item_id, description, quantity, amount`,
        [invoiceId, orderItemId, description, quantity, amount],
      );
      return res.rows[0];
    },
    async listInvoiceItems(client, invoiceIds) {
      if (invoiceIds.length === 0) return [];
      const res = await client.query(
        `SELECT id, invoice_id, order_item_id, description, quantity, amount
         FROM invoice_items WHERE invoice_id = ANY($1::uuid[]) ORDER BY id ASC`,
        [invoiceIds],
      );
      return res.rows;
    },
    async listInvoicePayments(client, invoiceId) {
      const res = await client.query(
        `SELECT id, invoice_id, payment_id, amount
         FROM invoice_payments WHERE invoice_id = $1 ORDER BY id ASC`,
        [invoiceId],
      );
      return res.rows;
    },
    async sumAllocatedForPayment(client, paymentId) {
      const res = await client.query(
        `SELECT COALESCE(SUM(amount), 0)::text AS total FROM invoice_payments WHERE payment_id = $1`,
        [paymentId],
      );
      return res.rows[0]?.total || '0.00';
    },
    async createInvoicePayment(client, { invoiceId, paymentId, amount }) {
      const res = await client.query(
        `INSERT INTO invoice_payments (invoice_id, payment_id, amount)
         VALUES ($1, $2, $3)
         RETURNING id, invoice_id, payment_id, amount`,
        [invoiceId, paymentId, amount],
      );
      return res.rows[0];
    },
    async listCreditNotesByInvoice(client, invoiceId) {
      const res = await client.query(
        `SELECT id, invoice_id, refund_id, amount, status
         FROM credit_notes WHERE invoice_id = $1 AND status <> 'void'`,
        [invoiceId],
      );
      return res.rows;
    },
    async createCreditNote(client, { invoiceId, refundId, amount }) {
      const res = await client.query(
        `INSERT INTO credit_notes (invoice_id, refund_id, amount, status)
         VALUES ($1, $2, $3, 'issued')
         RETURNING id, invoice_id, refund_id, amount, status`,
        [invoiceId, refundId ?? null, amount],
      );
      return res.rows[0];
    },
    async findDocumentByInvoiceId(client, invoiceId) {
      const res = await client.query(
        `SELECT id, invoice_id, supplier_bill_id, expense_id, storage_key, mime_type, sha256
         FROM financial_documents WHERE invoice_id = $1 LIMIT 1`,
        [invoiceId],
      );
      return res.rows[0] || null;
    },

    // Supplier Bills
    async listSupplierBills(client, limit) {
      const res = await client.query(
        `SELECT id, supplier_id, purchase_order_id, bill_number, due_at, amount, status
         FROM supplier_bills ORDER BY due_at ASC, id ASC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async findSupplierBillById(client, id) {
      const res = await client.query(
        `SELECT id, supplier_id, purchase_order_id, bill_number, due_at, amount, status
         FROM supplier_bills WHERE id = $1 LIMIT 1`,
        [id],
      );
      return res.rows[0] || null;
    },
    async findSupplierBillByIdForUpdate(client, id) {
      const res = await client.query(
        `SELECT id, supplier_id, purchase_order_id, bill_number, due_at, amount, status
         FROM supplier_bills WHERE id = $1 FOR UPDATE`,
        [id],
      );
      return res.rows[0] || null;
    },
    async createSupplierBill(client, { supplierId, purchaseOrderId, billNumber, dueAt, amount }) {
      const res = await client.query(
        `INSERT INTO supplier_bills (supplier_id, purchase_order_id, bill_number, due_at, amount, status)
         VALUES ($1, $2, $3, $4::date, $5, 'open')
         RETURNING id, supplier_id, purchase_order_id, bill_number, due_at, amount, status`,
        [supplierId, purchaseOrderId ?? null, billNumber, dueAt, amount],
      );
      return res.rows[0];
    },
    async listSupplierBillPayments(client, billId) {
      const res = await client.query(
        `SELECT id, supplier_bill_id, bank_transaction_id, amount, paid_at
         FROM supplier_bill_payments WHERE supplier_bill_id = $1 ORDER BY paid_at ASC`,
        [billId],
      );
      return res.rows;
    },
    async createSupplierBillPayment(client, { billId, bankTransactionId, amount }) {
      const res = await client.query(
        `INSERT INTO supplier_bill_payments (supplier_bill_id, bank_transaction_id, amount, paid_at)
         VALUES ($1, $2, $3, now())
         RETURNING id, supplier_bill_id, bank_transaction_id, amount, paid_at`,
        [billId, bankTransactionId ?? null, amount],
      );
      return res.rows[0];
    },
    async updateSupplierBillStatus(client, billId, status) {
      const res = await client.query(
        `UPDATE supplier_bills SET status = $2 WHERE id = $1
         RETURNING id, supplier_id, purchase_order_id, bill_number, due_at, amount, status`,
        [billId, status],
      );
      return res.rows[0] || null;
    },

    // Reconciliation
    async createReconRun(client, { source }) {
      const res = await client.query(
        `INSERT INTO reconciliation_runs (started_at, finished_at, source, status)
         VALUES (now(), NULL, $1, 'queued')
         RETURNING id, started_at, finished_at, source, status`,
        [source],
      );
      return res.rows[0];
    },
    async listReconRuns(client, limit) {
      const res = await client.query(
        `SELECT id, started_at, finished_at, source, status
         FROM reconciliation_runs ORDER BY started_at DESC LIMIT $1`,
        [limit],
      );
      return res.rows;
    },
    async findReconRunById(client, id) {
      const res = await client.query(
        `SELECT id, started_at, finished_at, source, status
         FROM reconciliation_runs WHERE id = $1 LIMIT 1`,
        [id],
      );
      return res.rows[0] || null;
    },
    async listReconMatches(client, runId) {
      const res = await client.query(
        `SELECT id, run_id, bank_transaction_id, settlement_item_id, payment_id, match_method, status
         FROM reconciliation_matches WHERE run_id = $1 ORDER BY id ASC`,
        [runId],
      );
      return res.rows;
    },
    async listReconExceptions(client, { runId, status, limit = 100 } = {}) {
      const conditions = [];
      const values = [];
      if (runId) {
        values.push(runId);
        conditions.push(`run_id = $${values.length}`);
      }
      if (status) {
        values.push(status);
        conditions.push(`status = $${values.length}`);
      }
      values.push(limit);
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const res = await client.query(
        `SELECT id, run_id, payment_id, bank_transaction_id, reason, status
         FROM reconciliation_exceptions ${whereClause} ORDER BY id ASC LIMIT $${values.length}`,
        values,
      );
      return res.rows;
    },
    async findReconExceptionByIdForUpdate(client, id) {
      const res = await client.query(
        `SELECT id, run_id, payment_id, bank_transaction_id, reason, status
         FROM reconciliation_exceptions WHERE id = $1 FOR UPDATE`,
        [id],
      );
      return res.rows[0] || null;
    },
    async resolveReconException(client, id, status) {
      const res = await client.query(
        `UPDATE reconciliation_exceptions SET status = $2 WHERE id = $1
         RETURNING id, run_id, payment_id, bank_transaction_id, reason, status`,
        [id, status],
      );
      return res.rows[0] || null;
    },
  };
}
