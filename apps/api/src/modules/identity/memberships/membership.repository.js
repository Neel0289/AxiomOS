/**
 * Repository for `platform.memberships`.
 */
export function createMembershipRepository(pool) {
  return {
    async listByTenant(tenantId, limit, client = pool) {
      const res = await client.query(
        `SELECT m.id, m.tenant_id, m.user_id, m.role_id, m.status, m.joined_at,
                u.email, u.status AS user_status,
                r.name AS role_name
         FROM platform.memberships m
         JOIN platform.users u ON u.id = m.user_id
         LEFT JOIN platform.roles r ON r.id = m.role_id
         WHERE m.tenant_id = $1
         ORDER BY m.joined_at ASC
         LIMIT $2`,
        [tenantId, limit],
      );
      return res.rows;
    },

    async findByIdAndTenant(membershipId, tenantId, client = pool) {
      const res = await client.query(
        `SELECT id, tenant_id, user_id, role_id, status, joined_at
         FROM platform.memberships
         WHERE id = $1 AND tenant_id = $2
         LIMIT 1`,
        [membershipId, tenantId],
      );
      return res.rows[0] || null;
    },

    async findAssignableRole(roleId, tenantId, client = pool) {
      const res = await client.query(
        `SELECT id, tenant_id, name, is_system
         FROM platform.roles
         WHERE id = $1 AND (tenant_id = $2 OR tenant_id IS NULL)
         LIMIT 1`,
        [roleId, tenantId],
      );
      return res.rows[0] || null;
    },

    async updateMembership({ membershipId, tenantId, roleId, hasRoleId, status }, client = pool) {
      const fields = [];
      const values = [membershipId, tenantId];
      if (hasRoleId) {
        values.push(roleId);
        fields.push(`role_id = $${values.length}`);
      }
      if (status !== undefined) {
        values.push(status);
        fields.push(`status = $${values.length}`);
      }
      const res = await client.query(
        `UPDATE platform.memberships
         SET ${fields.join(', ')}
         WHERE id = $1 AND tenant_id = $2
         RETURNING id, tenant_id, user_id, role_id, status, joined_at`,
        values,
      );
      return res.rows[0] || null;
    },
  };
}
