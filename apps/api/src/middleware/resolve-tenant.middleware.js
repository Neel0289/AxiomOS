import {
  ErrorCodes,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  uuidSchema,
} from '@axiom/contracts';
import { assertValidTenantSchemaName } from '@axiom/database';

/**
 * Resolves a tenant from trusted `platform.tenants` registry and verifies active membership
 * (or matching scoped API key). Never trusts caller headers as SQL schema identifiers.
 * @param {{ pool: import('pg').Pool, allowInactive?: boolean }} deps
 */
export function createResolveTenantMiddleware({ pool, allowInactive = false }) {
  return async function resolveTenant(req, _res, next) {
    if (!req.auth) {
      return next(new ForbiddenError('Authenticated context required', ErrorCodes.FORBIDDEN));
    }

    const candidateId = req.params?.tenantId || req.headers['x-tenant-id'];
    const parsedId = uuidSchema.safeParse(candidateId);
    if (!parsedId.success) {
      return next(new ValidationError('A valid canonical tenant UUID is required'));
    }
    const tenantId = parsedId.data;

    // Fetch tenant from trusted platform registry only
    const tenantRes = await pool.query(
      `SELECT id, slug, schema_name, business_name, status, created_at
       FROM platform.tenants
       WHERE id = $1
       LIMIT 1`,
      [tenantId],
    );
    const tenant = tenantRes.rows[0];
    if (!tenant) {
      return next(new NotFoundError('Tenant not found'));
    }

    // API key bound to a single tenant cannot cross into another tenant
    if (req.auth.type === 'api_key') {
      if (req.auth.apiKeyTenantId !== tenant.id) {
        return next(new ForbiddenError('API key is not authorized for this tenant'));
      }
      if (!allowInactive && tenant.status !== 'active') {
        return next(new ForbiddenError('Tenant is not active', ErrorCodes.TENANT_INACTIVE));
      }
      req.tenant = {
        ...tenant,
        schema_name: assertValidTenantSchemaName(tenant.schema_name),
      };
      req.membership = null;
      req.permissions = new Set(req.auth.scopes || []);
      return next();
    }

    // Platform admin may inspect tenant registry when explicitly allowed by route
    const membershipRes = await pool.query(
      `SELECT m.id, m.tenant_id, m.user_id, m.role_id, m.status, m.joined_at, r.name AS role_name
       FROM platform.memberships m
       LEFT JOIN platform.roles r ON r.id = m.role_id
       WHERE m.tenant_id = $1 AND m.user_id = $2
       LIMIT 1`,
      [tenant.id, req.auth.userId],
    );
    const membership = membershipRes.rows[0];

    if (!membership || membership.status !== 'active') {
      if (!req.auth.isPlatformAdmin) {
        return next(
          new ForbiddenError(
            'Active tenant membership required',
            ErrorCodes.TENANT_MEMBERSHIP_REQUIRED,
          ),
        );
      }
    }

    if (!allowInactive && tenant.status !== 'active' && !req.auth.isPlatformAdmin) {
      return next(new ForbiddenError('Tenant is not active', ErrorCodes.TENANT_INACTIVE));
    }

    const permissions = new Set();
    if (membership?.role_id) {
      const permRes = await pool.query(
        `SELECT p.code
         FROM platform.role_permissions rp
         JOIN platform.permissions p ON p.id = rp.permission_id
         WHERE rp.role_id = $1`,
        [membership.role_id],
      );
      for (const row of permRes.rows) {
        permissions.add(row.code);
      }
    }

    req.tenant = {
      ...tenant,
      schema_name: assertValidTenantSchemaName(tenant.schema_name),
    };
    req.membership = membership || null;
    req.permissions = permissions;
    return next();
  };
}

/**
 * Resolves an ACTIVE tenant strictly from `platform.tenants` for public storefront read routes
 * (e.g., Catalog GET /categories, GET /products, GET /products/:id/reviews).
 * Accepts tenant UUID via `X-Tenant-ID` header or `tenant_id` query param.
 * Never exposes `schema_name` and never trusts caller strings as SQL identifiers.
 * @param {{ pool: import('pg').Pool }} deps
 */
export function createResolvePublicTenantMiddleware({ pool }) {
  return async function resolvePublicTenant(req, _res, next) {
    const candidateId = req.headers['x-tenant-id'] || req.query?.tenant_id;
    const parsedId = uuidSchema.safeParse(candidateId);
    if (!parsedId.success) {
      return next(new ValidationError('A valid canonical tenant UUID is required (X-Tenant-ID)'));
    }

    const tenantRes = await pool.query(
      `SELECT id, slug, schema_name, business_name, status, created_at
       FROM platform.tenants
       WHERE id = $1 AND status = 'active'
       LIMIT 1`,
      [parsedId.data],
    );
    const tenant = tenantRes.rows[0];
    if (!tenant) {
      return next(new NotFoundError('Tenant not found'));
    }

    req.tenant = {
      ...tenant,
      schema_name: assertValidTenantSchemaName(tenant.schema_name),
    };
    return next();
  };
}
