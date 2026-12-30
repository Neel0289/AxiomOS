import { BusinessRuleError, ConflictError, NotFoundError } from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { toDiscountDto } from './discount.dto.js';

function assertPercentageWithin100(type, value) {
  if (type === 'percentage') {
    const [whole, frac = '00'] = String(value).split('.');
    const hundredths = Number(whole) * 100 + Number(frac.padEnd(2, '0').slice(0, 2));
    if (hundredths > 10000) {
      throw new BusinessRuleError('Percentage discount value cannot exceed 100.00');
    }
  }
}

export function createDiscountService({ pool, discountRepo, auditRecorder }) {
  return {
    /** AX-047: List discount offers */
    async listDiscounts({ tenant, limit = 50 }) {
      const rows = await withTenantTransaction(pool, tenant.schema_name, (client) =>
        discountRepo.list(client, limit),
      );
      return rows.map(toDiscountDto);
    },

    /** AX-046: Create discount offer */
    async createDiscount({ tenant, auth, requestId, body }) {
      assertPercentageWithin100(body.type, body.value);
      const created = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const dup = await discountRepo.findByCode(client, body.code);
        if (dup) {
          throw new ConflictError('A discount with this code already exists');
        }
        return discountRepo.create(client, {
          code: body.code,
          type: body.type,
          value: body.value,
          startsAt: body.starts_at ?? null,
          endsAt: body.ends_at ?? null,
        });
      });

      auditRecorder?.record?.({
        action: 'discount.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'discount',
        resource_id: created.id,
        request_id: requestId,
      });
      return toDiscountDto(created);
    },

    /** AX-048: Modify discount offer */
    async updateDiscount({ tenant, auth, requestId, discountId, body }) {
      const updated = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const existing = await discountRepo.findById(client, discountId);
        if (!existing) {
          throw new NotFoundError('Discount not found');
        }
        const effectiveType = body.type ?? existing.type;
        const effectiveValue = body.value ?? existing.value;
        assertPercentageWithin100(effectiveType, effectiveValue);

        const hasStartsAt = Object.prototype.hasOwnProperty.call(body, 'starts_at');
        const hasEndsAt = Object.prototype.hasOwnProperty.call(body, 'ends_at');
        const effectiveStart = hasStartsAt ? body.starts_at : existing.starts_at;
        const effectiveEnd = hasEndsAt ? body.ends_at : existing.ends_at;
        if (
          effectiveStart &&
          effectiveEnd &&
          new Date(effectiveEnd).getTime() <= new Date(effectiveStart).getTime()
        ) {
          throw new BusinessRuleError('ends_at must be later than starts_at');
        }

        if (body.code && body.code.toUpperCase() !== existing.code.toUpperCase()) {
          const dup = await discountRepo.findByCode(client, body.code);
          if (dup && dup.id !== discountId) {
            throw new ConflictError('A discount with this code already exists');
          }
        }

        return discountRepo.update(client, discountId, {
          code: body.code,
          type: body.type,
          value: body.value,
          hasStartsAt,
          startsAt: body.starts_at,
          hasEndsAt,
          endsAt: body.ends_at,
        });
      });

      auditRecorder?.record?.({
        action: 'discount.updated',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'discount',
        resource_id: updated.id,
        request_id: requestId,
      });
      return toDiscountDto(updated);
    },
  };
}
