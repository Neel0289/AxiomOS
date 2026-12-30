import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError } from '@axiom/contracts';
import { deriveTenantSchemaName, provisionTenantSchema, withTransaction } from '@axiom/database';
import { toTenantDto } from './tenant.dto.js';

/**
 * Tenant Registry & Provisioning Service (AX-011..AX-014, AX-025).
 * Notice: `schema_name` is NEVER returned to external API clients or accepted from them.
 */
export function createTenantService({ pool, tenantRepo, config, logger }) {
  return {
    /** AX-011: List accessible businesses */
    async listTenants({ auth, limit = 25 }) {
      const rows = await tenantRepo.listAccessibleTenants(auth.userId, limit);
      return rows.map((row) => ({
        ...toTenantDto(row),
        membership: {
          id: row.membership_id,
          role_id: row.role_id ?? null,
          status: row.membership_status,
          joined_at: row.joined_at,
        },
      }));
    },

    /** AX-012: Register and provision an isolated tenant business schema */
    async createTenant({ auth, business_name: businessName, slug }) {
      const existing = await tenantRepo.findBySlug(slug);
      if (existing) {
        throw new ConflictError('A business with this slug already exists');
      }

      const tenantId = randomUUID();
      const schemaName = deriveTenantSchemaName(slug, tenantId);

      // Step 1: Commit registry row + creator membership in platform schema
      const { tenant, membership } = await withTransaction(pool, async (client) => {
        const createdTenant = await tenantRepo.createTenant(
          {
            id: tenantId,
            slug,
            schemaName,
            businessName,
            status: 'provisioning',
          },
          client,
        );
        const createdMembership = await tenantRepo.createInitialMembership(
          { tenantId, userId: auth.userId },
          client,
        );
        return { tenant: createdTenant, membership: createdMembership };
      });

      // Step 2: Provision isolated PostgreSQL schema & baseline tenant migrations
      if (config.FEATURE_TENANT_AUTO_PROVISION) {
        try {
          await provisionTenantSchema(pool, schemaName, { logger });
          const activated = await tenantRepo.updateTenantStatus({
            tenantId: tenant.id,
            status: 'active',
          });
          return { tenant: toTenantDto(activated), membership };
        } catch (err) {
          logger?.error?.(
            { tenant_id: tenant.id, err: err instanceof Error ? err.message : String(err) },
            'Tenant schema provisioning failed',
          );
          await tenantRepo.updateTenantStatus({ tenantId: tenant.id, status: 'failed' });
          throw err;
        }
      }

      return { tenant: toTenantDto(tenant), membership };
    },

    /** AX-013: View business registry entry */
    async getTenant({ tenant }) {
      return toTenantDto(tenant);
    },

    /** AX-014: Update business details */
    async updateTenant({ tenant, business_name: businessName, slug }) {
      if (slug && slug !== tenant.slug) {
        const existing = await tenantRepo.findBySlug(slug);
        if (existing && existing.id !== tenant.id) {
          throw new ConflictError('A business with this slug already exists');
        }
      }
      const updated = await tenantRepo.updateTenantDetails({
        tenantId: tenant.id,
        businessName,
        slug,
      });
      if (!updated) {
        throw new NotFoundError('Tenant not found');
      }
      return toTenantDto(updated);
    },

    /** AX-025: Platform admin tenant lifecycle transition */
    async updateTenantStatus({ tenantId, status }) {
      const updated = await tenantRepo.updateTenantStatus({ tenantId, status });
      if (!updated) {
        throw new NotFoundError('Tenant not found');
      }
      return toTenantDto(updated);
    },
  };
}
