import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createRequestContextMiddleware } from './middleware/request-context.middleware.js';
import { createAuthenticateMiddleware } from './middleware/authenticate.middleware.js';
import {
  createResolvePublicTenantMiddleware,
  createResolveTenantMiddleware,
} from './middleware/resolve-tenant.middleware.js';
import { createRateLimiter } from './middleware/rate-limit.middleware.js';
import { notFoundMiddleware } from './middleware/not-found.middleware.js';
import { errorHandlerMiddleware } from './middleware/error-handler.middleware.js';
import { createHealthRouter } from './health/health.routes.js';
import { createIdentityRouter } from './modules/identity/identity.routes.js';
import { createCustomersRouter } from './modules/customers/customers.routes.js';
import { createCatalogRouter } from './modules/catalog/catalog.routes.js';
import { createOrdersRouter } from './modules/orders/orders.routes.js';
import { createInventoryRouter } from './modules/inventory/inventory.routes.js';
import { createPaymentsRouter } from './modules/payments/payments.routes.js';
import { createLedgerRouter } from './modules/ledger/ledger.routes.js';
import { createBillingRouter } from './modules/billing/billing.routes.js';
import { createOperationsRouter } from './modules/operations/operations.routes.js';

/**
 * Configure the Express application with strict middleware ordering.
 * @param {ReturnType<typeof import('./bootstrap/index.js').buildContainer>} container
 */
export function createApp(container) {
  const {
    config,
    logger,
    metrics,
    pool,
    cache,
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
  } = container;
  const app = express();

  app.disable('x-powered-by');
  if (config.TRUST_PROXY !== false && config.TRUST_PROXY !== 'false') {
    app.set('trust proxy', config.TRUST_PROXY === 'true' ? true : Number(config.TRUST_PROXY) || 1);
  }

  // 1. Correlation ID, structured logging, Prometheus metrics
  app.use(createRequestContextMiddleware({ logger, metrics }));

  // 2. Security headers & CORS allowlist
  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (config.CORS_ORIGINS.length === 0 || config.CORS_ORIGINS.includes(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    }),
  );

  // 3. Body parsing (bounded; preserves exact rawBody bytes for webhook signature verification)
  app.use(
    express.json({
      limit: config.BODY_LIMIT,
      verify(req, _res, buf) {
        req.rawBody = buf;
      },
    }),
  );

  // 4. Rate limiters
  const globalRateLimiter = createRateLimiter({
    cache,
    windowMs: config.RATE_LIMIT_WINDOW_MS,
    maxRequests: config.RATE_LIMIT_MAX_REQUESTS,
    keyPrefix: 'global',
    failOpen: config.RATE_LIMIT_FAIL_OPEN,
  });
  const authRateLimiter = createRateLimiter({
    cache,
    windowMs: config.RATE_LIMIT_WINDOW_MS,
    maxRequests: config.RATE_LIMIT_AUTH_MAX_REQUESTS,
    keyPrefix: 'auth',
    failOpen: config.RATE_LIMIT_FAIL_OPEN,
  });

  // 5. Operational health endpoints (root + /api/v1)
  const healthRouter = createHealthRouter({ config, metrics, checkDependencies });
  app.use(healthRouter);
  app.use('/api/v1', healthRouter);

  // 6. Auth & Tenant middlewares
  const authenticate = createAuthenticateMiddleware({ config, pool });
  const resolveTenant = createResolveTenantMiddleware({ pool, allowInactive: false });
  const resolveTenantAllowInactive = createResolveTenantMiddleware({ pool, allowInactive: true });
  const resolvePublicTenant = createResolvePublicTenantMiddleware({ pool });

  // 7. Mount v1 API routes (Phase 1: Identity — 25 APIs, Phase 2: Customers — 8 APIs)
  app.use('/api/v1', globalRateLimiter);
  app.use(
    '/api/v1',
    createIdentityRouter({
      authenticate,
      resolveTenant,
      resolveTenantAllowInactive,
      authRateLimiter,
      controllers: identityControllers,
    }),
  );
  app.use(
    '/api/v1',
    createCustomersRouter({
      authenticate,
      resolveTenant,
      controllers: customerControllers,
    }),
  );
  app.use(
    '/api/v1',
    createCatalogRouter({
      authenticate,
      resolveTenant,
      resolvePublicTenant,
      controllers: catalogControllers,
    }),
  );
  app.use(
    '/api/v1',
    createOrdersRouter({
      authenticate,
      resolveTenant,
      controllers: orderControllers,
    }),
  );
  app.use(
    '/api/v1',
    createInventoryRouter({
      authenticate,
      resolveTenant,
      controllers: inventoryControllers,
    }),
  );
  app.use(
    '/api/v1',
    createPaymentsRouter({
      authenticate,
      resolveTenant,
      resolvePublicTenant,
      controller: paymentsController,
    }),
  );
  app.use(
    '/api/v1',
    createLedgerRouter({
      authenticate,
      resolveTenant,
      controller: ledgerController,
    }),
  );
  app.use(
    '/api/v1',
    createBillingRouter({
      authenticate,
      resolveTenant,
      controller: billingController,
    }),
  );
  app.use(
    '/api/v1',
    createOperationsRouter({
      authenticate,
      resolveTenant,
      controller: operationsController,
    }),
  );

  // 8. 404 & centralized sanitized error handler
  app.use(notFoundMiddleware);
  app.use(errorHandlerMiddleware);

  return app;
}
