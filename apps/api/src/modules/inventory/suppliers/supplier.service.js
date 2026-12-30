import { NotFoundError } from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { toSupplierDto } from './supplier.dto.js';

export function createSupplierService({ pool, supplierRepo, auditRecorder }) {
  return {
    /** AX-072: List suppliers */
    async listSuppliers({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (client) =>
        supplierRepo.list(client, limit),
      );
      return rows.map(toSupplierDto);
    },

    /** AX-073: Register supplier */
    async createSupplier({ tenant, auth, requestId, name, email, status }) {
      const created = await withTenantTransaction(pool, tenant.schema_name, (client) =>
        supplierRepo.create(client, { name, email: email ?? null, status }),
      );
      auditRecorder?.record?.({
        action: 'supplier.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'supplier',
        resource_id: created.id,
        request_id: requestId,
      });
      return toSupplierDto(created);
    },

    /** AX-074: Update supplier */
    async updateSupplier({ tenant, auth, requestId, supplierId, body }) {
      const updated = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const existing = await supplierRepo.findById(client, supplierId);
        if (!existing) {
          throw new NotFoundError('Supplier not found');
        }
        return supplierRepo.update(client, supplierId, {
          name: body.name,
          hasEmail: Object.prototype.hasOwnProperty.call(body, 'email'),
          email: body.email,
          status: body.status,
        });
      });
      auditRecorder?.record?.({
        action: 'supplier.updated',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'supplier',
        resource_id: updated.id,
        request_id: requestId,
      });
      return toSupplierDto(updated);
    },
  };
}
