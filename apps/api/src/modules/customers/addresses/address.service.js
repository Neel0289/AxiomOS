import { ConflictError, ErrorCodes, NotFoundError } from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { toAddressDto } from './address.dto.js';

/**
 * Customer Address Service (AX-030..AX-033).
 * Prevents IDOR by verifying both tenant context and customer ownership on every operation.
 */
export function createCustomerAddressService({ pool, customerRepo, addressRepo, auditRecorder }) {
  return {
    /** AX-030: List customer addresses */
    async listAddresses({ tenant, customerId, limit = 25 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const customer = await customerRepo.findById(client, customerId);
        if (!customer) {
          throw new NotFoundError('Customer not found');
        }
        return addressRepo.listByCustomer(client, customerId, limit);
      });
      return rows.map(toAddressDto);
    },

    /** AX-031: Add customer address */
    async createAddress({ tenant, auth, requestId, customerId, body }) {
      const created = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const customer = await customerRepo.findById(client, customerId);
        if (!customer) {
          throw new NotFoundError('Customer not found');
        }
        return addressRepo.create(client, {
          customerId,
          line1: body.line1,
          city: body.city,
          state: body.state ?? null,
          postalCode: body.postal_code ?? null,
          countryCode: body.country_code,
        });
      });

      auditRecorder?.record?.({
        action: 'customer_address.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'customer_address',
        resource_id: created.id,
        request_id: requestId,
      });

      return toAddressDto(created);
    },

    /** AX-032: Update customer address */
    async updateAddress({ tenant, auth, requestId, customerId, addressId, body }) {
      const updated = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const existing = await addressRepo.findByIdAndCustomer(client, addressId, customerId);
        if (!existing) {
          throw new NotFoundError('Customer address not found');
        }
        return addressRepo.update(client, addressId, customerId, {
          line1: body.line1,
          city: body.city,
          state: body.state,
          hasState: Object.prototype.hasOwnProperty.call(body, 'state'),
          postalCode: body.postal_code,
          hasPostalCode: Object.prototype.hasOwnProperty.call(body, 'postal_code'),
          countryCode: body.country_code,
        });
      });

      auditRecorder?.record?.({
        action: 'customer_address.updated',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'customer_address',
        resource_id: updated.id,
        request_id: requestId,
      });

      return toAddressDto(updated);
    },

    /** AX-033: Remove saved address (safe refusal if referenced by an existing order) */
    async deleteAddress({ tenant, auth, requestId, customerId, addressId }) {
      await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const existing = await addressRepo.findByIdAndCustomer(client, addressId, customerId);
        if (!existing) {
          throw new NotFoundError('Customer address not found');
        }
        const inUse = await addressRepo.isReferencedByOrders(client, addressId);
        if (inUse) {
          throw new ConflictError(
            'Address is referenced by an existing order and cannot be deleted',
            ErrorCodes.ADDRESS_IN_USE,
          );
        }
        await addressRepo.remove(client, addressId, customerId);
      });

      auditRecorder?.record?.({
        action: 'customer_address.deleted',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'customer_address',
        resource_id: addressId,
        request_id: requestId,
      });
    },
  };
}
