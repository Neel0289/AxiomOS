/**
 * Parameterized PostgreSQL repository for `platform.users` and `platform.sessions`.
 */
export function createAuthRepository(pool) {
  return {
    async findUserByEmail(email, client = pool) {
      const res = await client.query(
        `SELECT id, email, password_hash, email_verified_at, status, created_at
         FROM platform.users
         WHERE email = $1
         LIMIT 1`,
        [email],
      );
      return res.rows[0] || null;
    },

    async findUserById(userId, client = pool) {
      const res = await client.query(
        `SELECT id, email, password_hash, email_verified_at, status, created_at
         FROM platform.users
         WHERE id = $1
         LIMIT 1`,
        [userId],
      );
      return res.rows[0] || null;
    },

    async createUser({ email, passwordHash }, client = pool) {
      const res = await client.query(
        `INSERT INTO platform.users (email, password_hash, status)
         VALUES ($1, $2, 'active')
         RETURNING id, email, email_verified_at, status, created_at`,
        [email, passwordHash],
      );
      return res.rows[0];
    },

    async markEmailVerified(userId, client = pool) {
      const res = await client.query(
        `UPDATE platform.users
         SET email_verified_at = now()
         WHERE id = $1 AND email_verified_at IS NULL
         RETURNING id, email, email_verified_at, status, created_at`,
        [userId],
      );
      return res.rows[0] || null;
    },

    async updatePasswordHash(userId, newHash, client = pool) {
      const res = await client.query(
        `UPDATE platform.users
         SET password_hash = $2
         WHERE id = $1
         RETURNING id, email, email_verified_at, status, created_at`,
        [userId, newHash],
      );
      return res.rows[0] || null;
    },

    async listUserMemberships(userId, client = pool) {
      const res = await client.query(
        `SELECT m.id, m.tenant_id, m.role_id, m.status, m.joined_at,
                t.slug AS tenant_slug, t.business_name, t.status AS tenant_status,
                r.name AS role_name
         FROM platform.memberships m
         JOIN platform.tenants t ON t.id = m.tenant_id
         LEFT JOIN platform.roles r ON r.id = m.role_id
         WHERE m.user_id = $1 AND m.status = 'active'
         ORDER BY m.joined_at DESC`,
        [userId],
      );
      return res.rows;
    },

    async createSession({ id, userId, refreshTokenHash, expiresAt }, client = pool) {
      const res = await client.query(
        `INSERT INTO platform.sessions (id, user_id, refresh_token_hash, expires_at)
         VALUES ($1, $2, $3, $4)
         RETURNING id, user_id, refresh_token_hash, expires_at, revoked_at`,
        [id, userId, refreshTokenHash, expiresAt],
      );
      return res.rows[0];
    },

    async findSessionForUpdate(sessionId, client) {
      const res = await client.query(
        `SELECT id, user_id, refresh_token_hash, expires_at, revoked_at
         FROM platform.sessions
         WHERE id = $1
         FOR UPDATE`,
        [sessionId],
      );
      return res.rows[0] || null;
    },

    async rotateSessionHash({ sessionId, newHash, newExpiresAt }, client) {
      const res = await client.query(
        `UPDATE platform.sessions
         SET refresh_token_hash = $2, expires_at = $3
         WHERE id = $1 AND revoked_at IS NULL
         RETURNING id, user_id, expires_at, revoked_at`,
        [sessionId, newHash, newExpiresAt],
      );
      return res.rows[0] || null;
    },

    async revokeSessionById(sessionId, userId, client = pool) {
      const res = await client.query(
        `UPDATE platform.sessions
         SET revoked_at = COALESCE(revoked_at, now())
         WHERE id = $1 AND user_id = $2
         RETURNING id, revoked_at`,
        [sessionId, userId],
      );
      return res.rows[0] || null;
    },

    async revokeAllUserSessions(userId, client = pool) {
      const res = await client.query(
        `UPDATE platform.sessions
         SET revoked_at = now()
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId],
      );
      return res.rowCount || 0;
    },
  };
}
