import { ConflictError, NotFoundError } from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { toCustomerDto } from './profile.dto.js';

/**
 * Customer Profile Service (AX-026..AX-029).
 * Uses structured PII-safe audit recording (persisted to audit_logs once Phase 9 lands).
 */
export function createCustomerProfileService({ pool, customerRepo, auditRecorder }) {
  return {
    /** AX-026: List tenant customers (bounded cursor pagination) */
    async listCustomers({ tenant, limit = 25, cursor, status, q }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (client) =>
        customerRepo.list(client, { limit, cursor, status, q }),
      );
      const hasMore = rows.length > limit;
      const items = hasMore ? rows.slice(0, limit) : rows;
      return {
        items: items.map(toCustomerDto),
        meta: {
          limit,
          has_more: hasMore,
          next_cursor: hasMore ? items[items.length - 1].id : null,
        },
      };
    },

    /** AX-027: Create customer record */
    async createCustomer({ tenant, auth, requestId, email, first_name, last_name, phone, status }) {
      const normalizedEmail = email.trim().toLowerCase();
      const created = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const existing = await customerRepo.findByEmail(client, normalizedEmail);
        if (existing) {
          throw new ConflictError('A customer with this email already exists');
        }
        return customerRepo.create(client, {
          email: normalizedEmail,
          firstName: first_name,
          lastName: last_name ?? null,
          phone: phone ?? null,
          status,
        });
      });

      auditRecorder?.record?.({
        action: 'customer.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'customer',
        resource_id: created.id,
        request_id: requestId,
      });

      return toCustomerDto(created);
    },

    /** AX-028: Read customer profile */
    async getCustomer({ tenant, customerId }) {
      const row = await withTenantTransaction(pool, tenant.schema_name, (client) =>
        customerRepo.findById(client, customerId),
      );
      if (!row) {
        throw new NotFoundError('Customer not found');
      }
      return toCustomerDto(row);
    },

    /** AX-029: Update customer profile */
    async updateCustomer({ tenant, auth, requestId, customerId, body }) {
      const updated = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const existing = await customerRepo.findById(client, customerId);
        if (!existing) {
          throw new NotFoundError('Customer not found');
        }

        const normalizedEmail =
          body.email !== undefined ? body.email.trim().toLowerCase() : undefined;
        if (normalizedEmail && normalizedEmail !== existing.email.toLowerCase()) {
          const dup = await customerRepo.findByEmail(client, normalizedEmail);
          if (dup && dup.id !== customerId) {
            throw new ConflictError('Another customer already uses this email');
          }
        }

        return customerRepo.update(client, customerId, {
          email: normalizedEmail,
          firstName: body.first_name,
          lastName: body.last_name,
          hasLastName: Object.prototype.hasOwnProperty.call(body, 'last_name'),
          phone: body.phone,
          hasPhone: Object.prototype.hasOwnProperty.call(body, 'phone'),
          status: body.status,
        });
      });

      auditRecorder?.record?.({
        action: 'customer.updated',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'customer',
        resource_id: updated.id,
        request_id: requestId,
      });

      return toCustomerDto(updated);
    },
  };
}
