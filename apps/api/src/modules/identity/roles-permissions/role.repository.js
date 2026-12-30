/**
 * Repository for `platform.roles`, `platform.permissions`, and `platform.role_permissions`.
 */
export function createRoleRepository(pool) {
  return {
    async listRolesWithPermissions(tenantId, client = pool) {
      const res = await client.query(
        `SELECT r.id, r.tenant_id, r.name, r.is_system,
                COALESCE(
                  array_agg(p.code ORDER BY p.code) FILTER (WHERE p.code IS NOT NULL),
                  ARRAY[]::varchar[]
                ) AS permissions
         FROM platform.roles r
         LEFT JOIN platform.role_permissions rp ON rp.role_id = r.id
         LEFT JOIN platform.permissions p ON p.id = rp.permission_id
         WHERE r.tenant_id = $1 OR r.tenant_id IS NULL
         GROUP BY r.id, r.tenant_id, r.name, r.is_system
         ORDER BY r.is_system DESC, r.name ASC`,
        [tenantId],
      );
      return res.rows;
    },

    async createTenantRole({ tenantId, name }, client = pool) {
      const res = await client.query(
        `INSERT INTO platform.roles (tenant_id, name, is_system)
         VALUES ($1, $2, false)
         RETURNING id, tenant_id, name, is_system`,
        [tenantId, name],
      );
      return res.rows[0];
    },

    async findTenantOwnedRole(roleId, tenantId, client = pool) {
      const res = await client.query(
        `SELECT id, tenant_id, name, is_system
         FROM platform.roles
         WHERE id = $1 AND tenant_id = $2
         LIMIT 1`,
        [roleId, tenantId],
      );
      return res.rows[0] || null;
    },

    async findPermissionsByCodes(codes, client) {
      if (codes.length === 0) return [];
      const res = await client.query(
        `SELECT id, code, description FROM platform.permissions WHERE code = ANY($1::varchar[])`,
        [codes],
      );
      return res.rows;
    },

    async replaceRolePermissions(roleId, permissionIds, client) {
      await client.query(`DELETE FROM platform.role_permissions WHERE role_id = $1`, [roleId]);
      for (const permId of permissionIds) {
        await client.query(
          `INSERT INTO platform.role_permissions (role_id, permission_id) VALUES ($1, $2)`,
          [roleId, permId],
        );
      }
    },
  };
}
