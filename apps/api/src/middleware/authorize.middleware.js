import { ErrorCodes, ForbiddenError, UnauthorizedError } from '@axiom/contracts';

/**
 * Require the authenticated user to be an active platform administrator.
 * (Bootstrap allowlist via PLATFORM_ADMIN_USER_IDS until DEC-002 is finalized.)
 */
export function requirePlatformAdmin(req, _res, next) {
  if (!req.auth) {
    return next(new UnauthorizedError());
  }
  if (!req.auth.isPlatformAdmin) {
    return next(
      new ForbiddenError(
        'Platform administrator privileges required',
        ErrorCodes.PLATFORM_ADMIN_REQUIRED,
      ),
    );
  }
  return next();
}

/**
 * Require active membership (and provisional permission code when caller uses an API key
 * or when a role has explicit permissions configured — DEC-001).
 * @param {string} permissionCode
 */
export function requireTenantPermission(permissionCode) {
  return function authorizePermission(req, _res, next) {
    if (!req.auth) {
      return next(new UnauthorizedError());
    }
    if (req.auth.isPlatformAdmin) {
      return next();
    }
    if (req.auth.type === 'api_key') {
      if (req.permissions?.has(permissionCode) || req.permissions?.has('*')) {
        return next();
      }
      return next(new ForbiddenError(`API key lacks required scope: ${permissionCode}`));
    }
    if (!req.membership || req.membership.status !== 'active') {
      return next(
        new ForbiddenError(
          'Active tenant membership required',
          ErrorCodes.TENANT_MEMBERSHIP_REQUIRED,
        ),
      );
    }
    // DEC-001: If the caller's role has explicit permission rows assigned, enforce them strictly.
    // Otherwise, active tenant membership authorizes the tenant-level operation provisionally.
    if (req.membership.role_id && req.permissions && req.permissions.size > 0) {
      if (!req.permissions.has(permissionCode)) {
        return next(new ForbiddenError(`Missing required permission: ${permissionCode}`));
      }
    }
    return next();
  };
}
