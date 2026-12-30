/**
 * Repository for `platform.invitations`.
 */
export function createInvitationRepository(pool) {
  return {
    async findAssignableRole(roleId, tenantId, client = pool) {
      const res = await client.query(
        `SELECT id FROM platform.roles
         WHERE id = $1 AND (tenant_id = $2 OR tenant_id IS NULL)
         LIMIT 1`,
        [roleId, tenantId],
      );
      return res.rows[0] || null;
    },

    async createInvitation(
      { tenantId, invitedBy, roleId, email, tokenHash, expiresAt },
      client = pool,
    ) {
      const res = await client.query(
        `INSERT INTO platform.invitations (tenant_id, invited_by, role_id, email, token_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, tenant_id, invited_by, role_id, email, expires_at`,
        [tenantId, invitedBy, roleId ?? null, email, tokenHash, expiresAt],
      );
      return res.rows[0];
    },

    async findByTokenHashForUpdate(tokenHash, client) {
      const res = await client.query(
        `SELECT id, tenant_id, invited_by, role_id, email, token_hash, expires_at
         FROM platform.invitations
         WHERE token_hash = $1
         FOR UPDATE`,
        [tokenHash],
      );
      return res.rows[0] || null;
    },

    async deleteInvitation(invitationId, client) {
      await client.query(`DELETE FROM platform.invitations WHERE id = $1`, [invitationId]);
    },

    async upsertMembership({ tenantId, userId, roleId }, client) {
      const res = await client.query(
        `INSERT INTO platform.memberships (tenant_id, user_id, role_id, status)
         VALUES ($1, $2, $3, 'active')
         ON CONFLICT (tenant_id, user_id)
         DO UPDATE SET role_id = COALESCE(EXCLUDED.role_id, platform.memberships.role_id),
                       status = 'active'
         RETURNING id, tenant_id, user_id, role_id, status, joined_at`,
        [tenantId, userId, roleId ?? null],
      );
      return res.rows[0];
    },
  };
}
