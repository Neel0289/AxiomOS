import { createCacheClient } from '@axiom/cache';
import { loadConfig } from '@axiom/config';
import { checkDatabaseHealth, createPool, withTenantTransaction } from '@axiom/database';
import { createJobProducer } from '@axiom/messaging';
import { createLogger, createMetricsRegistry, initTracing } from '@axiom/observability';
import { createAuthRepository } from '../modules/identity/auth/auth.repository.js';
import { createAuthService } from '../modules/identity/auth/auth.service.js';
import { createAuthController } from '../modules/identity/auth/auth.controller.js';
import { createTenantRepository } from '../modules/identity/tenants/tenant.repository.js';
import { createTenantService } from '../modules/identity/tenants/tenant.service.js';
import { createTenantController } from '../modules/identity/tenants/tenant.controller.js';
import { createMembershipRepository } from '../modules/identity/memberships/membership.repository.js';
import { createMembershipService } from '../modules/identity/memberships/membership.service.js';
import { createMembershipController } from '../modules/identity/memberships/membership.controller.js';
import { createInvitationRepository } from '../modules/identity/invitations/invitation.repository.js';
import { createInvitationService } from '../modules/identity/invitations/invitation.service.js';
import { createInvitationController } from '../modules/identity/invitations/invitation.controller.js';
import { createRoleRepository } from '../modules/identity/roles-permissions/role.repository.js';
import { createRoleService } from '../modules/identity/roles-permissions/role.service.js';
import { createRoleController } from '../modules/identity/roles-permissions/role.controller.js';
import { createApiKeyRepository } from '../modules/identity/api-keys/api-key.repository.js';
import { createApiKeyService } from '../modules/identity/api-keys/api-key.service.js';
import { createApiKeyController } from '../modules/identity/api-keys/api-key.controller.js';
import { createCustomerProfileRepository } from '../modules/customers/profiles/profile.repository.js';
import { createCustomerProfileService } from '../modules/customers/profiles/profile.service.js';
import { createCustomerProfileController } from '../modules/customers/profiles/profile.controller.js';
import { createCustomerAddressRepository } from '../modules/customers/addresses/address.repository.js';
import { createCustomerAddressService } from '../modules/customers/addresses/address.service.js';
import { createCustomerAddressController } from '../modules/customers/addresses/address.controller.js';
import { createCatalogCache } from '../modules/catalog/catalog.cache.js';
import { createCategoryRepository } from '../modules/catalog/categories/category.repository.js';
import { createCategoryService } from '../modules/catalog/categories/category.service.js';
import { createCategoryController } from '../modules/catalog/categories/category.controller.js';
import { createProductRepository } from '../modules/catalog/products/product.repository.js';
import { createProductService } from '../modules/catalog/products/product.service.js';
import { createProductController } from '../modules/catalog/products/product.controller.js';
import { createDiscountRepository } from '../modules/catalog/discounts/discount.repository.js';
import { createDiscountService } from '../modules/catalog/discounts/discount.service.js';
import { createDiscountController } from '../modules/catalog/discounts/discount.controller.js';
import { createReviewRepository } from '../modules/catalog/reviews/review.repository.js';
import { createReviewService } from '../modules/catalog/reviews/review.service.js';
import { createReviewController } from '../modules/catalog/reviews/review.controller.js';
import { createCartRepository } from '../modules/orders/carts/cart.repository.js';
import { createCartService } from '../modules/orders/carts/cart.service.js';
import { createCartController } from '../modules/orders/carts/cart.controller.js';
import { createOrderRepository } from '../modules/orders/orders/order.repository.js';
import { createOrderService } from '../modules/orders/orders/order.service.js';
import { createOrderController } from '../modules/orders/orders/order.controller.js';
import { createShipmentRepository } from '../modules/orders/shipments/shipment.repository.js';
import { createShipmentService } from '../modules/orders/shipments/shipment.service.js';
import { createShipmentController } from '../modules/orders/shipments/shipment.controller.js';
import { createReturnRepository } from '../modules/orders/returns/return.repository.js';
import { createReturnService } from '../modules/orders/returns/return.service.js';
import { createReturnController } from '../modules/orders/returns/return.controller.js';
import { createWarehouseRepository } from '../modules/inventory/warehouses/warehouse.repository.js';
import { createWarehouseService } from '../modules/inventory/warehouses/warehouse.service.js';
import { createWarehouseController } from '../modules/inventory/warehouses/warehouse.controller.js';
import { createStockRepository } from '../modules/inventory/stock/stock.repository.js';
import { createStockService } from '../modules/inventory/stock/stock.service.js';
import { createStockController } from '../modules/inventory/stock/stock.controller.js';
import { createSupplierRepository } from '../modules/inventory/suppliers/supplier.repository.js';
import { createSupplierService } from '../modules/inventory/suppliers/supplier.service.js';
import { createSupplierController } from '../modules/inventory/suppliers/supplier.controller.js';
import { createPurchaseOrderRepository } from '../modules/inventory/purchase-orders/purchase-order.repository.js';
import { createPurchaseOrderService } from '../modules/inventory/purchase-orders/purchase-order.service.js';
import { createPurchaseOrderController } from '../modules/inventory/purchase-orders/purchase-order.controller.js';
import { createSandboxPaymentAdapter } from '../modules/payments/payment-provider.adapter.js';
import { createPaymentsRepository } from '../modules/payments/payments.repository.js';
import { createPaymentsService } from '../modules/payments/payments.service.js';
import { createPaymentsController } from '../modules/payments/payments.controller.js';
import { createLedgerRepository } from '../modules/ledger/ledger.repository.js';
import { createLedgerService } from '../modules/ledger/ledger.service.js';
import { createLedgerController } from '../modules/ledger/ledger.controller.js';
import { createBillingRepository } from '../modules/billing/billing.repository.js';
import { createBillingService } from '../modules/billing/billing.service.js';
import { createBillingController } from '../modules/billing/billing.controller.js';
import { createOperationsRepository } from '../modules/operations/operations.repository.js';
import { createOperationsService } from '../modules/operations/operations.service.js';
import { createOperationsController } from '../modules/operations/operations.controller.js';

function createEmailAdapter(config, logger) {
  if (config.EMAIL_PROVIDER === 'disabled') {
    return {
      provider: 'disabled',
      async send() {
        return { accepted: false, reason: 'disabled' };
      },
    };
  }
  return {
    provider: config.EMAIL_PROVIDER,
    async send(message) {
      // Never log raw tokens outside explicit development debug inspection
      logger.info(
        { email_provider: config.EMAIL_PROVIDER, type: message.type, to: message.to },
        'Dispatched email via sandbox/console adapter (no external email sent)',
      );
      return { accepted: true };
    },
  };
}

/**
 * Composition root for the Axiom OS API process.
 * Accepts optional dependency overrides for isolated testing.
 */
export function buildContainer(overrides = {}) {
  const config = overrides.config ?? loadConfig();
  const logger =
    overrides.logger ??
    createLogger({
      serviceName: config.OTEL_SERVICE_NAME,
      level: config.LOG_LEVEL,
      pretty: config.LOG_PRETTY,
    });
  const metrics = overrides.metrics ?? createMetricsRegistry();
  const pool = overrides.pool ?? createPool(config);
  const cache =
    overrides.cache !== undefined
      ? overrides.cache
      : createCacheClient({
          url: config.REDIS_CACHE_URL,
          keyPrefix: config.REDIS_CACHE_KEY_PREFIX,
          defaultTtlSeconds: config.REDIS_CACHE_DEFAULT_TTL_SECONDS,
          logger,
        });
  const jobProducer =
    overrides.jobProducer !== undefined
      ? overrides.jobProducer
      : createJobProducer({
          url: config.REDIS_QUEUE_URL,
          prefix: config.BULLMQ_PREFIX,
          defaultAttempts: config.WORKER_JOB_MAX_ATTEMPTS,
          defaultBackoffMs: config.WORKER_JOB_BACKOFF_MS,
          logger,
        });
  const emailAdapter = overrides.emailAdapter ?? createEmailAdapter(config, logger);

  // Identity repositories & services
  const authRepo = createAuthRepository(pool);
  const tenantRepo = createTenantRepository(pool);
  const membershipRepo = createMembershipRepository(pool);
  const invitationRepo = createInvitationRepository(pool);
  const roleRepo = createRoleRepository(pool);
  const apiKeyRepo = createApiKeyRepository(pool);

  const authService = createAuthService({
    pool,
    authRepo,
    config,
    metrics,
    emailAdapter,
    jobProducer,
  });
  const tenantService = createTenantService({ pool, tenantRepo, config, logger });
  const membershipService = createMembershipService({ membershipRepo });
  const invitationService = createInvitationService({
    pool,
    invitationRepo,
    config,
    emailAdapter,
    jobProducer,
  });
  const roleService = createRoleService({ pool, roleRepo });
  const apiKeyService = createApiKeyService({ apiKeyRepo, config });

  const identityControllers = {
    auth: createAuthController(authService),
    tenant: createTenantController(tenantService),
    membership: createMembershipController(membershipService),
    invitation: createInvitationController(invitationService),
    role: createRoleController(roleService),
    apiKey: createApiKeyController(apiKeyService),
  };

  // Operations repository (instantiated early so auditRecorder can persist into audit_logs)
  const operationsRepo = createOperationsRepository();

  // PII-safe structured audit recorder port (persists to tenant audit_logs when table exists)
  const auditRecorder = overrides.auditRecorder ?? {
    record(event) {
      logger.info({ audit: true, ...event }, 'Audit event recorded');
      if (event.tenant_schema && pool?.connect) {
        withTenantTransaction(pool, event.tenant_schema, (client) =>
          operationsRepo.insertAuditLogIfPresent(client, {
            actorUserId: event.actor_user_id ?? null,
            actorType: event.actor_type ?? 'user',
            action: event.action,
            resourceType: event.resource_type,
            resourceId: event.resource_id ?? null,
            requestId: event.request_id ?? null,
            metadata: event.metadata ?? {},
          }),
        ).catch((err) => {
          logger.warn(
            { err: err instanceof Error ? err.message : String(err), action: event.action },
            'Failed to persist audit_logs row (structured log emitted)',
          );
        });
      }
    },
  };

  // Customers repositories & services (Phase 2 — 8 APIs)
  const customerProfileRepo = createCustomerProfileRepository();
  const customerAddressRepo = createCustomerAddressRepository();
  const customerProfileService = createCustomerProfileService({
    pool,
    customerRepo: customerProfileRepo,
    auditRecorder,
  });
  const customerAddressService = createCustomerAddressService({
    pool,
    customerRepo: customerProfileRepo,
    addressRepo: customerAddressRepo,
    auditRecorder,
  });

  const customerControllers = {
    profile: createCustomerProfileController(customerProfileService),
    address: createCustomerAddressController(customerAddressService),
  };

  // Catalog repositories, cache & services (Phase 3 — 15 APIs)
  const catalogCache = createCatalogCache(cache, {
    ttlSeconds: Math.min(config.REDIS_CACHE_DEFAULT_TTL_SECONDS, 60),
  });
  const categoryRepo = createCategoryRepository();
  const productRepo = createProductRepository();
  const discountRepo = createDiscountRepository();
  const reviewRepo = createReviewRepository();

  const categoryService = createCategoryService({
    pool,
    categoryRepo,
    catalogCache,
    auditRecorder,
  });
  const productService = createProductService({
    pool,
    productRepo,
    categoryRepo,
    catalogCache,
    auditRecorder,
  });
  const discountService = createDiscountService({
    pool,
    discountRepo,
    auditRecorder,
  });
  const reviewService = createReviewService({
    pool,
    reviewRepo,
    productRepo,
    customerRepo: customerProfileRepo,
    auditRecorder,
  });

  const catalogControllers = {
    category: createCategoryController(categoryService),
    product: createProductController(productService),
    discount: createDiscountController(discountService),
    review: createReviewController(reviewService),
  };

  // Inventory repositories & services (Phase 5 — 16 APIs)
  const warehouseRepo = createWarehouseRepository();
  const stockRepo = createStockRepository();
  const supplierRepo = createSupplierRepository();
  const poRepo = createPurchaseOrderRepository();

  const warehouseService = createWarehouseService({ pool, warehouseRepo, auditRecorder });
  const stockService = createStockService({ pool, stockRepo, config, auditRecorder });
  const supplierService = createSupplierService({ pool, supplierRepo, auditRecorder });
  const poService = createPurchaseOrderService({
    pool,
    poRepo,
    supplierRepo,
    warehouseRepo,
    stockRepo,
    auditRecorder,
  });

  const inventoryControllers = {
    warehouse: createWarehouseController(warehouseService),
    stock: createStockController(stockService),
    supplier: createSupplierController(supplierService),
    purchaseOrder: createPurchaseOrderController(poService),
  };

  // Real transactional inventoryPort wired into Orders checkout (AX-054) & cancel (AX-057)
  const inventoryPort = overrides.inventoryPort ?? stockService.inventoryPort;

  // Orders repositories & services (Phase 4 — 15 APIs)
  const cartRepo = createCartRepository();
  const orderRepo = createOrderRepository();
  const shipmentRepo = createShipmentRepository();
  const returnRepo = createReturnRepository();

  const cartService = createCartService({
    pool,
    cartRepo,
    orderRepo,
    customerRepo: customerProfileRepo,
    addressRepo: customerAddressRepo,
    discountRepo,
    inventoryPort,
    config,
    auditRecorder,
  });
  const orderService = createOrderService({
    pool,
    orderRepo,
    shipmentRepo,
    inventoryPort,
    auditRecorder,
  });
  const shipmentService = createShipmentService({
    pool,
    orderRepo,
    shipmentRepo,
    auditRecorder,
  });
  const returnService = createReturnService({
    pool,
    orderRepo,
    returnRepo,
    auditRecorder,
  });

  const orderControllers = {
    cart: createCartController(cartService),
    order: createOrderController(orderService),
    shipment: createShipmentController(shipmentService),
    ret: createReturnController(returnService),
  };

  // Payments repository, sandbox adapter & controller (Phase 6 — 10 APIs)
  const paymentProviderAdapter =
    overrides.paymentProviderAdapter ??
    createSandboxPaymentAdapter({ provider: config.PAYMENT_PROVIDER });
  const paymentsRepo = createPaymentsRepository();
  const paymentsService = createPaymentsService({
    pool,
    paymentsRepo,
    orderRepo,
    returnRepo,
    providerAdapter: paymentProviderAdapter,
    config,
    auditRecorder,
  });
  const paymentsController = createPaymentsController(paymentsService);

  // Ledger repository, service & controller (Phase 7 — 27 APIs)
  const ledgerRepo = createLedgerRepository();
  const ledgerService = createLedgerService({
    pool,
    ledgerRepo,
    supplierRepo,
    auditRecorder,
  });
  const ledgerController = createLedgerController(ledgerService);

  // Billing & Reconciliation repository, service & controller (Phase 8 — 15 APIs)
  const billingRepo = createBillingRepository();
  const billingService = createBillingService({
    pool,
    billingRepo,
    orderRepo,
    paymentsRepo,
    supplierRepo,
    auditRecorder,
  });
  const billingController = createBillingController(billingService);

  // Operations service & controller (Phase 9 — AX-132..AX-150; AX-151..AX-153 in health router)
  const operationsService = createOperationsService({
    pool,
    operationsRepo,
    config,
    auditRecorder,
  });
  const operationsController = createOperationsController(operationsService);

  async function checkDependencies() {
    const [database, redisCache, redisQueue] = await Promise.all([
      checkDatabaseHealth(pool),
      cache ? cache.health() : Promise.resolve({ ok: false, latencyMs: null }),
      jobProducer ? jobProducer.health() : Promise.resolve({ ok: false, latencyMs: null }),
    ]);
    return { database, redisCache, redisQueue };
  }

  let tracingHandle = { shutdown: async () => {} };

  return {
    config,
    logger,
    metrics,
    pool,
    cache,
    jobProducer,
    emailAdapter,
    auditRecorder,
    identityControllers,
    customerControllers,
    catalogControllers,
    orderControllers,
    inventoryControllers,
    paymentsController,
    ledgerController,
    billingController,
    operationsController,
    checkDependencies,
    async init() {
      tracingHandle = await initTracing({
        enabled: config.OTEL_ENABLED,
        serviceName: config.OTEL_SERVICE_NAME,
        exporterEndpoint: config.OTEL_EXPORTER_OTLP_ENDPOINT,
        logger,
      });
    },
    async close() {
      await Promise.allSettled([
        tracingHandle.shutdown(),
        cache?.close?.(),
        jobProducer?.close?.(),
        pool?.end?.(),
      ]);
    },
  };
}
