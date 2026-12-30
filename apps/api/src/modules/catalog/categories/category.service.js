import { BusinessRuleError, ConflictError, NotFoundError } from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { toCategoryDto } from './category.dto.js';

export function createCategoryService({ pool, categoryRepo, catalogCache, auditRecorder }) {
  return {
    /** AX-034: List categories (cache-aside) */
    async listCategories({ tenant, limit = 100 }) {
      const cacheKey = `categories:limit:${limit}`;
      const cached = await catalogCache?.get(tenant.id, cacheKey);
      if (cached) return cached;

      const rows = await withTenantTransaction(pool, tenant.schema_name, (client) =>
        categoryRepo.list(client, limit),
      );
      const data = rows.map(toCategoryDto);
      await catalogCache?.set(tenant.id, cacheKey, data);
      return data;
    },

    /** AX-035: Create category */
    async createCategory({ tenant, auth, requestId, parent_id: parentId, name, slug }) {
      const created = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        if (parentId) {
          const parent = await categoryRepo.findById(client, parentId);
          if (!parent) {
            throw new BusinessRuleError('Parent category not found in this tenant');
          }
        }
        const dup = await categoryRepo.findBySlug(client, slug);
        if (dup) {
          throw new ConflictError('A category with this slug already exists');
        }
        return categoryRepo.create(client, { parentId: parentId ?? null, name, slug });
      });

      await catalogCache?.invalidateTenant(tenant.id);
      auditRecorder?.record?.({
        action: 'category.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'category',
        resource_id: created.id,
        request_id: requestId,
      });
      return toCategoryDto(created);
    },

    /** AX-036: Update category */
    async updateCategory({ tenant, auth, requestId, categoryId, body }) {
      const updated = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const existing = await categoryRepo.findById(client, categoryId);
        if (!existing) {
          throw new NotFoundError('Category not found');
        }
        const hasParentId = Object.prototype.hasOwnProperty.call(body, 'parent_id');
        if (hasParentId && body.parent_id) {
          if (body.parent_id === categoryId) {
            throw new BusinessRuleError('Category cannot be its own parent');
          }
          const parent = await categoryRepo.findById(client, body.parent_id);
          if (!parent) {
            throw new BusinessRuleError('Parent category not found in this tenant');
          }
        }
        if (body.slug && body.slug.toLowerCase() !== existing.slug.toLowerCase()) {
          const dup = await categoryRepo.findBySlug(client, body.slug);
          if (dup && dup.id !== categoryId) {
            throw new ConflictError('A category with this slug already exists');
          }
        }
        return categoryRepo.update(client, categoryId, {
          hasParentId,
          parentId: body.parent_id,
          name: body.name,
          slug: body.slug,
        });
      });

      await catalogCache?.invalidateTenant(tenant.id);
      auditRecorder?.record?.({
        action: 'category.updated',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'category',
        resource_id: updated.id,
        request_id: requestId,
      });
      return toCategoryDto(updated);
    },
  };
}
