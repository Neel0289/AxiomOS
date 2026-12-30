import { ConflictError, NotFoundError } from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { toWarehouseDto } from './warehouse.dto.js';

export function createWarehouseService({ pool, warehouseRepo, auditRecorder }) {
  return {
    /** AX-064: List warehouses */
    async listWarehouses({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (client) =>
        warehouseRepo.list(client, limit),
      );
      return rows.map(toWarehouseDto);
    },

    /** AX-065: Create warehouse with mandatory nonblank address */
    async createWarehouse({ tenant, auth, requestId, name, code, address }) {
      const created = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const dup = await warehouseRepo.findByCode(client, code);
        if (dup) {
          throw new ConflictError('A warehouse with this code already exists');
        }
        return warehouseRepo.create(client, { name, code, address });
      });

      auditRecorder?.record?.({
        action: 'warehouse.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'warehouse',
        resource_id: created.id,
        request_id: requestId,
      });
      return toWarehouseDto(created);
    },

    /** AX-066: Update warehouse details */
    async updateWarehouse({ tenant, auth, requestId, warehouseId, body }) {
      const updated = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const existing = await warehouseRepo.findById(client, warehouseId);
        if (!existing) {
          throw new NotFoundError('Warehouse not found');
        }
        if (body.code && body.code.toUpperCase() !== existing.code.toUpperCase()) {
          const dup = await warehouseRepo.findByCode(client, body.code);
          if (dup && dup.id !== warehouseId) {
            throw new ConflictError('A warehouse with this code already exists');
          }
        }
        return warehouseRepo.update(client, warehouseId, body);
      });

      auditRecorder?.record?.({
        action: 'warehouse.updated',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'warehouse',
        resource_id: updated.id,
        request_id: requestId,
      });
      return toWarehouseDto(updated);
    },
  };
}
