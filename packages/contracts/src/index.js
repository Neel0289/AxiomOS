import { z } from 'zod';

/**
 * Standard machine-readable error codes shared across API modules.
 */
export const ErrorCodes = Object.freeze({
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  BAD_REQUEST: 'BAD_REQUEST',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  UNPROCESSABLE_ENTITY: 'UNPROCESSABLE_ENTITY',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  GATEWAY_TIMEOUT: 'GATEWAY_TIMEOUT',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  TOKEN_INVALID: 'TOKEN_INVALID',
  TOKEN_REUSED: 'TOKEN_REUSED',
  ACCOUNT_DISABLED: 'ACCOUNT_DISABLED',
  TENANT_INACTIVE: 'TENANT_INACTIVE',
  TENANT_MEMBERSHIP_REQUIRED: 'TENANT_MEMBERSHIP_REQUIRED',
  INVITATION_INVALID: 'INVITATION_INVALID',
  INVITATION_EXPIRED: 'INVITATION_EXPIRED',
  API_KEY_INVALID: 'API_KEY_INVALID',
  API_KEY_REVOKED: 'API_KEY_REVOKED',
  PLATFORM_ADMIN_REQUIRED: 'PLATFORM_ADMIN_REQUIRED',
  ADDRESS_IN_USE: 'ADDRESS_IN_USE',
  PRICE_CONFLICT: 'PRICE_CONFLICT',
  CART_EXPIRED: 'CART_EXPIRED',
  CART_EMPTY: 'CART_EMPTY',
  INVALID_STATE_TRANSITION: 'INVALID_STATE_TRANSITION',
  SHIPPING_ADDRESS_REQUIRED: 'SHIPPING_ADDRESS_REQUIRED',
  INVENTORY_RESERVATION_UNAVAILABLE: 'INVENTORY_RESERVATION_UNAVAILABLE',
  INSUFFICIENT_STOCK: 'INSUFFICIENT_STOCK',
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  IDEMPOTENCY_KEY_REQUIRED: 'IDEMPOTENCY_KEY_REQUIRED',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  REFUND_LIMIT_EXCEEDED: 'REFUND_LIMIT_EXCEEDED',
  INVALID_WEBHOOK_SIGNATURE: 'INVALID_WEBHOOK_SIGNATURE',
  JOURNAL_UNBALANCED: 'JOURNAL_UNBALANCED',
  PERIOD_CLOSED: 'PERIOD_CLOSED',
  ACCOUNT_INACTIVE: 'ACCOUNT_INACTIVE',
  ALLOCATION_EXCEEDS_BALANCE: 'ALLOCATION_EXCEEDS_BALANCE',
  CREDIT_LIMIT_EXCEEDED: 'CREDIT_LIMIT_EXCEEDED',
  SSRF_BLOCKED: 'SSRF_BLOCKED',
  INVALID_UPLOAD: 'INVALID_UPLOAD',
  SELF_APPROVAL_FORBIDDEN: 'SELF_APPROVAL_FORBIDDEN',
});

/**
 * Base application error class mapped safely by global Express error middleware.
 */
export class AppError extends Error {
  /**
   * @param {object} params
   * @param {string} params.code
   * @param {string} params.message
   * @param {number} [params.statusCode=500]
   * @param {unknown} [params.details]
   * @param {boolean} [params.expose=true]
   */
  constructor({ code, message, statusCode = 500, details, expose = true }) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    this.expose = expose;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Request validation failed', details) {
    super({ code: ErrorCodes.VALIDATION_ERROR, message, statusCode: 400, details });
    this.name = 'ValidationError';
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required', code = ErrorCodes.UNAUTHENTICATED) {
    super({ code, message, statusCode: 401 });
    this.name = 'UnauthorizedError';
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Insufficient permission', code = ErrorCodes.FORBIDDEN) {
    super({ code, message, statusCode: 403 });
    this.name = 'ForbiddenError';
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found', code = ErrorCodes.NOT_FOUND) {
    super({ code, message, statusCode: 404 });
    this.name = 'NotFoundError';
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource conflict', code = ErrorCodes.CONFLICT, details) {
    super({ code, message, statusCode: 409, details });
    this.name = 'ConflictError';
  }
}

export class BusinessRuleError extends AppError {
  constructor(message = 'Business rule violated', code = ErrorCodes.UNPROCESSABLE_ENTITY, details) {
    super({ code, message, statusCode: 422, details });
    this.name = 'BusinessRuleError';
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = 'Service temporarily unavailable', code = ErrorCodes.SERVICE_UNAVAILABLE) {
    super({ code, message, statusCode: 503 });
    this.name = 'ServiceUnavailableError';
  }
}

/**
 * Standard success envelope.
 * @param {unknown} data
 * @param {string} requestId
 * @param {Record<string, unknown>} [meta]
 */
export function okEnvelope(data, requestId, meta) {
  const body = {
    success: true,
    data,
    request_id: requestId,
  };
  if (meta !== undefined) {
    body.meta = meta;
  }
  return body;
}

/**
 * Standard error envelope (never leaks SQL, stack traces, or secrets).
 * @param {{ code: string, message: string, details?: unknown }} error
 * @param {string} requestId
 */
export function errorEnvelope(error, requestId) {
  const payload = {
    code: error.code,
    message: error.message,
  };
  if (error.details !== undefined) {
    payload.details = error.details;
  }
  return {
    error: payload,
    request_id: requestId,
  };
}

export const uuidSchema = z.string().uuid('Must be a valid canonical UUID');

export const paginationQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: z.string().min(1).max(256).optional(),
  })
  .strict();

/**
 * Provisional tenant lifecycle statuses (see docs/decisions/unresolved-decisions.md DEC-005).
 */
export const TENANT_STATUSES = Object.freeze(['provisioning', 'active', 'suspended', 'archived']);
export const USER_STATUSES = Object.freeze(['active', 'suspended', 'disabled']);
export const MEMBERSHIP_STATUSES = Object.freeze(['active', 'suspended', 'removed']);
export const CUSTOMER_STATUSES = Object.freeze(['active', 'inactive', 'blocked']);
export const PRODUCT_TYPES = Object.freeze(['physical', 'digital']);
export const PRODUCT_STATUSES = Object.freeze(['draft', 'active', 'archived']);
export const DISCOUNT_TYPES = Object.freeze(['fixed', 'percentage']);
export const CART_STATUSES = Object.freeze(['active', 'checked_out', 'expired', 'abandoned']);
export const ORDER_STATUSES = Object.freeze([
  'pending',
  'confirmed',
  'processing',
  'shipped',
  'delivered',
  'cancelled',
]);
export const SHIPMENT_STATUSES = Object.freeze([
  'pending',
  'packed',
  'in_transit',
  'delivered',
  'failed',
  'cancelled',
]);
export const RETURN_STATUSES = Object.freeze([
  'requested',
  'approved',
  'rejected',
  'received',
  'refunded',
  'cancelled',
]);
export const SUPPLIER_STATUSES = Object.freeze(['active', 'inactive']);
export const PURCHASE_ORDER_STATUSES = Object.freeze([
  'draft',
  'submitted',
  'partially_received',
  'received',
  'cancelled',
]);
export const ACCOUNT_TYPES = Object.freeze(['asset', 'liability', 'equity', 'revenue', 'expense']);
export const RESERVATION_STATUSES = Object.freeze(['active', 'fulfilled', 'released', 'expired']);

/**
 * Exact non-negative decimal money string schema (e.g. "499.00").
 * Avoids JavaScript binary floating-point arithmetic for authoritative money values.
 */
export const decimalMoneySchema = z
  .string()
  .trim()
  .regex(
    /^\d{1,16}(\.\d{1,2})?$/,
    'Must be a valid non-negative decimal string with up to 2 decimals',
  )
  .transform((val) => {
    const [whole, frac = ''] = val.split('.');
    return `${whole.replace(/^0+(?=\d)/, '')}.${frac.padEnd(2, '0')}`;
  });

/**
 * Format a numeric/string DB money column as a canonical 2-decimal string without float math.
 * @param {string | number} value
 * @returns {string}
 */
export function formatDecimalMoney(value) {
  const raw = String(value).trim();
  const [whole, frac = ''] = raw.split('.');
  return `${whole}.${frac.padEnd(2, '0').slice(0, 2)}`;
}

/**
 * Convert a canonical decimal money string (e.g. "499.50") to exact BigInt minor units (49950n).
 * Strictly avoids JavaScript floating-point arithmetic.
 * @param {string | number} value
 * @returns {bigint}
 */
export function toMinorUnits(value) {
  const raw = String(value).trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(raw)) {
    throw new Error(`Invalid decimal money value: ${raw}`);
  }
  const neg = raw.startsWith('-');
  const abs = neg ? raw.slice(1) : raw;
  const [whole, frac = ''] = abs.split('.');
  const minor = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'));
  return neg ? -minor : minor;
}

/**
 * Convert BigInt minor units (e.g. 49950n) back to a canonical 2-decimal string ("499.50").
 * @param {bigint} minorUnits
 * @returns {string}
 */
export function fromMinorUnits(minorUnits) {
  const neg = minorUnits < 0n;
  const abs = neg ? -minorUnits : minorUnits;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
}

export const currencyCodeSchema = z
  .string()
  .trim()
  .transform((val) => val.toUpperCase())
  .refine((val) => /^[A-Z]{3}$/.test(val), {
    message: 'currency must be a 3-letter ISO-4217 currency code (e.g. INR, USD)',
  });

/**
 * Provisional permission code constants (NOT finalized production RBAC matrix — DEC-001).
 */
export const ProvisionalPermissions = Object.freeze({
  TENANT_READ: 'tenants.read',
  TENANT_UPDATE: 'tenants.update',
  MEMBERSHIPS_READ: 'memberships.read',
  MEMBERSHIPS_MANAGE: 'memberships.manage',
  INVITATIONS_CREATE: 'invitations.create',
  ROLES_READ: 'roles.read',
  ROLES_MANAGE: 'roles.manage',
  API_KEYS_READ: 'api_keys.read',
  API_KEYS_MANAGE: 'api_keys.manage',
  CUSTOMERS_READ: 'customers.read',
  CUSTOMERS_WRITE: 'customers.write',
  CUSTOMER_ADDRESSES_READ: 'customer_addresses.read',
  CUSTOMER_ADDRESSES_WRITE: 'customer_addresses.write',
  CATALOG_WRITE: 'catalog.write',
  DISCOUNTS_READ: 'discounts.read',
  DISCOUNTS_WRITE: 'discounts.write',
  REVIEWS_WRITE: 'reviews.write',
  CARTS_WRITE: 'carts.write',
  ORDERS_READ: 'orders.read',
  ORDERS_WRITE: 'orders.write',
  SHIPMENTS_READ: 'shipments.read',
  SHIPMENTS_WRITE: 'shipments.write',
  RETURNS_READ: 'returns.read',
  RETURNS_WRITE: 'returns.write',
  RETURNS_DECIDE: 'returns.decide',
  WAREHOUSES_READ: 'warehouses.read',
  WAREHOUSES_WRITE: 'warehouses.write',
  INVENTORY_READ: 'inventory.read',
  INVENTORY_ADJUST: 'inventory.adjust',
  INVENTORY_ADJUST_APPROVE: 'inventory.adjust.approve',
  SUPPLIERS_READ: 'suppliers.read',
  SUPPLIERS_WRITE: 'suppliers.write',
  PURCHASE_ORDERS_READ: 'purchase_orders.read',
  PURCHASE_ORDERS_WRITE: 'purchase_orders.write',
  PAYMENTS_READ: 'payments.read',
  PAYMENTS_WRITE: 'payments.write',
  REFUNDS_WRITE: 'refunds.write',
  SETTLEMENTS_READ: 'settlements.read',
  LEDGER_READ: 'ledger.read',
  LEDGER_WRITE: 'ledger.write',
  LEDGER_POST: 'ledger.post',
  REPORTS_READ: 'reports.read',
  BILLING_READ: 'billing.read',
  BILLING_WRITE: 'billing.write',
  RECONCILIATION_RUN: 'reconciliation.run',
  APPROVALS_READ: 'approvals.read',
  APPROVALS_REQUEST: 'approvals.request',
  APPROVALS_DECIDE: 'approvals.decide',
  AUDIT_READ: 'audit.read',
  NOTIFICATIONS_READ: 'notifications.read',
  NOTIFICATIONS_MANAGE: 'notifications.manage',
  WEBHOOKS_READ: 'webhooks.read',
  WEBHOOKS_MANAGE: 'webhooks.manage',
  FILES_UPLOAD: 'files.upload',
  FILES_READ: 'files.read',
  INTEGRATIONS_READ: 'integrations.read',
  INTEGRATIONS_MANAGE: 'integrations.manage',
  RISK_ALERTS_READ: 'risk_alerts.read',
  RISK_ALERTS_RESOLVE: 'risk_alerts.resolve',
});
