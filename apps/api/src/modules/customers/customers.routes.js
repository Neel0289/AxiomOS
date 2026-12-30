import { Router } from 'express';
import { ProvisionalPermissions, paginationQuerySchema } from '@axiom/contracts';
import { requireTenantPermission } from '../../middleware/authorize.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  createCustomerSchema,
  customerIdParamSchema,
  listCustomersQuerySchema,
  updateCustomerSchema,
} from './profiles/profile.schema.js';
import {
  createAddressSchema,
  customerAddressParamsSchema,
  updateAddressSchema,
} from './addresses/address.schema.js';

/**
 * Mounts all 8 Phase 2 Customers endpoints (AX-026 through AX-033) under `/api/v1`.
 * Every route enforces authenticated caller + verified tenant context (`X-Tenant-ID`).
 */
export function createCustomersRouter({ authenticate, resolveTenant, controllers }) {
  const router = Router();
  const { profile, address } = controllers;

  // --- Customer Profiles (AX-026 to AX-029) ---
  router.get(
    '/customers',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CUSTOMERS_READ),
    validateRequest({ query: listCustomersQuerySchema }),
    profile.list,
  );
  router.post(
    '/customers',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CUSTOMERS_WRITE),
    validateRequest({ body: createCustomerSchema }),
    profile.create,
  );
  router.get(
    '/customers/:customerId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CUSTOMERS_READ),
    validateRequest({ params: customerIdParamSchema }),
    profile.getById,
  );
  router.patch(
    '/customers/:customerId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CUSTOMERS_WRITE),
    validateRequest({ params: customerIdParamSchema, body: updateCustomerSchema }),
    profile.update,
  );

  // --- Customer Addresses (AX-030 to AX-033) ---
  router.get(
    '/customers/:customerId/addresses',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CUSTOMER_ADDRESSES_READ),
    validateRequest({ params: customerIdParamSchema, query: paginationQuerySchema }),
    address.list,
  );
  router.post(
    '/customers/:customerId/addresses',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CUSTOMER_ADDRESSES_WRITE),
    validateRequest({ params: customerIdParamSchema, body: createAddressSchema }),
    address.create,
  );
  router.patch(
    '/customers/:customerId/addresses/:addressId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CUSTOMER_ADDRESSES_WRITE),
    validateRequest({ params: customerAddressParamsSchema, body: updateAddressSchema }),
    address.update,
  );
  router.delete(
    '/customers/:customerId/addresses/:addressId',
    authenticate,
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.CUSTOMER_ADDRESSES_WRITE),
    validateRequest({ params: customerAddressParamsSchema }),
    address.remove,
  );

  return router;
}
