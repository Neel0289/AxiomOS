import { Router } from 'express';
import { ProvisionalPermissions, paginationQuerySchema } from '@axiom/contracts';
import {
  requirePlatformAdmin,
  requireTenantPermission,
} from '../../middleware/authorize.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  emailVerificationConfirmSchema,
  loginSchema,
  logoutSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  refreshSchema,
  registerSchema,
} from './auth/auth.schema.js';
import {
  adminUpdateTenantStatusSchema,
  createTenantSchema,
  tenantIdParamSchema,
  updateTenantSchema,
} from './tenants/tenant.schema.js';
import { membershipParamsSchema, updateMembershipSchema } from './memberships/membership.schema.js';
import { acceptInvitationSchema, createInvitationSchema } from './invitations/invitation.schema.js';
import {
  assignRolePermissionsSchema,
  createRoleSchema,
  roleParamsSchema,
} from './roles-permissions/role.schema.js';
import { apiKeyParamsSchema, createApiKeySchema } from './api-keys/api-key.schema.js';

/**
 * Mounts all 25 Phase 1 Identity endpoints (AX-001 through AX-025) under `/api/v1`.
 */
export function createIdentityRouter({
  authenticate,
  resolveTenant,
  resolveTenantAllowInactive,
  authRateLimiter,
  controllers,
}) {
  const router = Router();
  const { auth, tenant, membership, invitation, role, apiKey } = controllers;

  // --- Auth (AX-001 to AX-010) ---
  router.post(
    '/auth/register',
    authRateLimiter,
    validateRequest({ body: registerSchema }),
    auth.register,
  );
  router.post('/auth/login', authRateLimiter, validateRequest({ body: loginSchema }), auth.login);
  router.post(
    '/auth/refresh',
    authRateLimiter,
    validateRequest({ body: refreshSchema }),
    auth.refresh,
  );
  router.post('/auth/logout', authenticate, validateRequest({ body: logoutSchema }), auth.logout);
  router.post('/auth/logout-all', authenticate, auth.logoutAll);
  router.get('/auth/me', authenticate, auth.me);
  router.post(
    '/auth/email-verification',
    authenticate,
    authRateLimiter,
    auth.requestEmailVerification,
  );
  router.post(
    '/auth/email-verification/confirm',
    authRateLimiter,
    validateRequest({ body: emailVerificationConfirmSchema }),
    auth.confirmEmailVerification,
  );
  router.post(
    '/auth/password-reset',
    authRateLimiter,
    validateRequest({ body: passwordResetRequestSchema }),
    auth.requestPasswordReset,
  );
  router.post(
    '/auth/password-reset/confirm',
    authRateLimiter,
    validateRequest({ body: passwordResetConfirmSchema }),
    auth.confirmPasswordReset,
  );

  // --- Tenants (AX-011 to AX-014) ---
  router.get(
    '/tenants',
    authenticate,
    validateRequest({ query: paginationQuerySchema }),
    tenant.list,
  );
  router.post(
    '/tenants',
    authenticate,
    validateRequest({ body: createTenantSchema }),
    tenant.create,
  );
  router.get(
    '/tenants/:tenantId',
    authenticate,
    validateRequest({ params: tenantIdParamSchema }),
    resolveTenantAllowInactive,
    requireTenantPermission(ProvisionalPermissions.TENANT_READ),
    tenant.getById,
  );
  router.patch(
    '/tenants/:tenantId',
    authenticate,
    validateRequest({ params: tenantIdParamSchema, body: updateTenantSchema }),
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.TENANT_UPDATE),
    tenant.update,
  );

  // --- Memberships (AX-015 to AX-016) ---
  router.get(
    '/tenants/:tenantId/memberships',
    authenticate,
    validateRequest({ params: tenantIdParamSchema, query: paginationQuerySchema }),
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.MEMBERSHIPS_READ),
    membership.list,
  );
  router.patch(
    '/tenants/:tenantId/memberships/:membershipId',
    authenticate,
    validateRequest({ params: membershipParamsSchema, body: updateMembershipSchema }),
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.MEMBERSHIPS_MANAGE),
    membership.update,
  );

  // --- Invitations (AX-017 to AX-018) ---
  router.post(
    '/tenants/:tenantId/invitations',
    authenticate,
    validateRequest({ params: tenantIdParamSchema, body: createInvitationSchema }),
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.INVITATIONS_CREATE),
    invitation.create,
  );
  router.post(
    '/invitations/accept',
    authenticate,
    validateRequest({ body: acceptInvitationSchema }),
    invitation.accept,
  );

  // --- Roles & Permissions (AX-019 to AX-021) ---
  router.get(
    '/tenants/:tenantId/roles',
    authenticate,
    validateRequest({ params: tenantIdParamSchema }),
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.ROLES_READ),
    role.list,
  );
  router.post(
    '/tenants/:tenantId/roles',
    authenticate,
    validateRequest({ params: tenantIdParamSchema, body: createRoleSchema }),
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.ROLES_MANAGE),
    role.create,
  );
  router.patch(
    '/tenants/:tenantId/roles/:roleId/permissions',
    authenticate,
    validateRequest({ params: roleParamsSchema, body: assignRolePermissionsSchema }),
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.ROLES_MANAGE),
    role.assignPermissions,
  );

  // --- API Keys (AX-022 to AX-024) ---
  router.get(
    '/tenants/:tenantId/api-keys',
    authenticate,
    validateRequest({ params: tenantIdParamSchema, query: paginationQuerySchema }),
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.API_KEYS_READ),
    apiKey.list,
  );
  router.post(
    '/tenants/:tenantId/api-keys',
    authenticate,
    validateRequest({ params: tenantIdParamSchema, body: createApiKeySchema }),
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.API_KEYS_MANAGE),
    apiKey.create,
  );
  router.post(
    '/tenants/:tenantId/api-keys/:keyId/revoke',
    authenticate,
    validateRequest({ params: apiKeyParamsSchema }),
    resolveTenant,
    requireTenantPermission(ProvisionalPermissions.API_KEYS_MANAGE),
    apiKey.revoke,
  );

  // --- Platform Admin Tenant Lifecycle (AX-025) ---
  router.patch(
    '/admin/tenants/:tenantId/status',
    authenticate,
    requirePlatformAdmin,
    validateRequest({ params: tenantIdParamSchema, body: adminUpdateTenantStatusSchema }),
    tenant.adminUpdateStatus,
  );

  return router;
}
