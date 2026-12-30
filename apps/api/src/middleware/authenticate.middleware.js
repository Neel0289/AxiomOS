import { ErrorCodes, UnauthorizedError } from '@axiom/contracts';
import { sha256Hex, verifyAccessToken, isPlatformAdminUser } from '@axiom/security';

/**
 * Create Bearer JWT / scoped API key authentication middleware.
 * Populates `req.auth` with verified identity claims.
 * @param {{ config: object, pool: import('pg').Pool }} deps
 */
export function createAuthenticateMiddleware({ config, pool }) {
  return async function authenticate(req, _res, next) {
    const authHeader = req.headers.authorization;
    const apiKeyHeader = req.headers['x-api-key'];

    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (!token) {
        return next(new UnauthorizedError('Missing bearer token', ErrorCodes.TOKEN_INVALID));
      }
      try {
        const payload = await verifyAccessToken(token, {
          secret: config.JWT_ACCESS_SECRET,
          issuer: config.JWT_ISSUER,
          audience: config.JWT_AUDIENCE,
        });
        req.auth = {
          type: 'jwt',
          userId: payload.sub,
          email: payload.email,
          sessionId: typeof payload.sid === 'string' ? payload.sid : null,
          isPlatformAdmin: isPlatformAdminUser(payload.sub, config.PLATFORM_ADMIN_USER_IDS),
          scopes: null,
          apiKeyTenantId: null,
        };
        return next();
      } catch {
        return next(
          new UnauthorizedError('Invalid or expired access token', ErrorCodes.TOKEN_INVALID),
        );
      }
    }

    if (typeof apiKeyHeader === 'string' && apiKeyHeader.trim().length > 0) {
      const keyHash = sha256Hex(apiKeyHeader.trim());
      const result = await pool.query(
        `SELECT id, tenant_id, created_by, scopes, revoked_at
         FROM platform.api_keys
         WHERE key_hash = $1
         LIMIT 1`,
        [keyHash],
      );
      const keyRow = result.rows[0];
      if (!keyRow || keyRow.revoked_at !== null) {
        return next(
          new UnauthorizedError('Invalid or revoked API key', ErrorCodes.API_KEY_INVALID),
        );
      }
      req.auth = {
        type: 'api_key',
        userId: keyRow.created_by,
        apiKeyId: keyRow.id,
        apiKeyTenantId: keyRow.tenant_id,
        scopes: Array.isArray(keyRow.scopes) ? keyRow.scopes : [],
        isPlatformAdmin: false,
        sessionId: null,
      };
      return next();
    }

    return next(new UnauthorizedError('Authentication required', ErrorCodes.UNAUTHENTICATED));
  };
}
