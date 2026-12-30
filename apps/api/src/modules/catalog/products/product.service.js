import { BusinessRuleError, ConflictError, ErrorCodes, NotFoundError } from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { toPriceHistoryDto, toProductDto, toVariantDto } from './product.dto.js';

export function createProductService({
  pool,
  productRepo,
  categoryRepo,
  catalogCache,
  auditRecorder,
}) {
  return {
    /** AX-037: List searchable products with effective pricing */
    async listProducts({ tenant, limit = 25, cursor, category_id, product_type, status, q, sort }) {
      const cacheKey = `products:${JSON.stringify({ limit, cursor, category_id, product_type, status, q, sort })}`;
      const cached = await catalogCache?.get(tenant.id, cacheKey);
      if (cached) return cached;

      const result = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const rows = await productRepo.list(client, {
          limit,
          cursor,
          categoryId: category_id,
          productType: product_type,
          status,
          q,
          sort,
        });
        const hasMore = rows.length > limit;
        const page = hasMore ? rows.slice(0, limit) : rows;
        const variants = await productRepo.listVariantsByProductIds(
          client,
          page.map((p) => p.id),
        );
        const byProduct = new Map();
        for (const v of variants) {
          if (!byProduct.has(v.product_id)) byProduct.set(v.product_id, []);
          byProduct.get(v.product_id).push(toVariantDto(v));
        }

        return {
          items: page.map((p) => toProductDto(p, byProduct.get(p.id) || [])),
          meta: {
            limit,
            has_more: hasMore,
            next_cursor: hasMore ? page[page.length - 1].id : null,
          },
        };
      });

      await catalogCache?.set(tenant.id, cacheKey, result);
      return result;
    },

    /** AX-038: Create product with mandatory product_type ('physical' | 'digital') */
    async createProduct({ tenant, auth, requestId, body }) {
      const created = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        if (body.category_id) {
          const cat = await categoryRepo.findById(client, body.category_id);
          if (!cat) {
            throw new BusinessRuleError('Category not found in this tenant');
          }
        }
        const dup = await productRepo.findBySku(client, body.sku);
        if (dup) {
          throw new ConflictError('A product with this SKU already exists');
        }
        return productRepo.create(client, {
          categoryId: body.category_id ?? null,
          sku: body.sku,
          name: body.name,
          productType: body.product_type,
          status: body.status,
          description: body.description ?? null,
        });
      });

      await catalogCache?.invalidateTenant(tenant.id);
      auditRecorder?.record?.({
        action: 'product.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'product',
        resource_id: created.id,
        request_id: requestId,
      });
      return toProductDto(created, []);
    },

    /** AX-039: Read product details with variants & price history (cache-aside) */
    async getProduct({ tenant, productId }) {
      const cacheKey = `product:${productId}`;
      const cached = await catalogCache?.get(tenant.id, cacheKey);
      if (cached) return cached;

      const data = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const product = await productRepo.findById(client, productId);
        if (!product) {
          throw new NotFoundError('Product not found');
        }
        const variants = await productRepo.listVariantsByProductIds(client, [product.id]);
        const history = await productRepo.listPriceHistoryByVariantIds(
          client,
          variants.map((v) => v.id),
        );
        const historyByVariant = new Map();
        for (const h of history) {
          if (!historyByVariant.has(h.variant_id)) historyByVariant.set(h.variant_id, []);
          historyByVariant.get(h.variant_id).push(h);
        }
        return toProductDto(
          product,
          variants.map((v) => toVariantDto(v, historyByVariant.get(v.id) || [])),
        );
      });

      await catalogCache?.set(tenant.id, cacheKey, data);
      return data;
    },

    /** AX-040: Update product metadata and type */
    async updateProduct({ tenant, auth, requestId, productId, body }) {
      const updated = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const existing = await productRepo.findById(client, productId);
        if (!existing) {
          throw new NotFoundError('Product not found');
        }
        const hasCategoryId = Object.prototype.hasOwnProperty.call(body, 'category_id');
        if (hasCategoryId && body.category_id) {
          const cat = await categoryRepo.findById(client, body.category_id);
          if (!cat) {
            throw new BusinessRuleError('Category not found in this tenant');
          }
        }
        if (body.sku && body.sku.toUpperCase() !== existing.sku.toUpperCase()) {
          const dup = await productRepo.findBySku(client, body.sku);
          if (dup && dup.id !== productId) {
            throw new ConflictError('A product with this SKU already exists');
          }
        }
        return productRepo.update(client, productId, {
          hasCategoryId,
          categoryId: body.category_id,
          sku: body.sku,
          name: body.name,
          productType: body.product_type,
          status: body.status,
          hasDescription: Object.prototype.hasOwnProperty.call(body, 'description'),
          description: body.description,
        });
      });

      await catalogCache?.invalidateTenant(tenant.id);
      auditRecorder?.record?.({
        action: 'product.updated',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'product',
        resource_id: updated.id,
        request_id: requestId,
      });
      return toProductDto(updated);
    },

    /** AX-041: Add product variant (records initial price history row atomically) */
    async createVariant({ tenant, auth, requestId, productId, body }) {
      const created = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const product = await productRepo.findById(client, productId);
        if (!product) {
          throw new NotFoundError('Product not found');
        }
        const dup = await productRepo.findVariantBySku(client, body.sku);
        if (dup) {
          throw new ConflictError('A variant with this SKU already exists');
        }
        const variant = await productRepo.createVariant(client, {
          productId,
          sku: body.sku,
          attributes: body.attributes ?? {},
          price: body.price,
          currency: body.currency,
        });
        await productRepo.insertPriceHistory(client, {
          variantId: variant.id,
          amount: body.price,
          currency: body.currency,
          effectiveFrom: new Date().toISOString(),
        });
        return variant;
      });

      await catalogCache?.invalidateTenant(tenant.id);
      auditRecorder?.record?.({
        action: 'product_variant.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'product_variant',
        resource_id: created.id,
        request_id: requestId,
      });
      return toVariantDto(created);
    },

    /** AX-042: Update product variant (row-locked; preserves price history when price changes) */
    async updateVariant({ tenant, auth, requestId, productId, variantId, body }) {
      const updated = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const existing = await productRepo.findVariantByIdAndProductForUpdate(
          client,
          variantId,
          productId,
        );
        if (!existing) {
          throw new NotFoundError('Product variant not found');
        }
        if (body.sku && body.sku.toUpperCase() !== existing.sku.toUpperCase()) {
          const dup = await productRepo.findVariantBySku(client, body.sku);
          if (dup && dup.id !== variantId) {
            throw new ConflictError('A variant with this SKU already exists');
          }
        }
        const variant = await productRepo.updateVariant(client, variantId, productId, {
          sku: body.sku,
          attributes: body.attributes,
          price: body.price,
          currency: body.currency,
        });
        if (body.price !== undefined || body.currency !== undefined) {
          await productRepo.insertPriceHistory(client, {
            variantId: variant.id,
            amount: body.price ?? existing.price,
            currency: body.currency ?? existing.currency,
            effectiveFrom: new Date().toISOString(),
          });
        }
        return variant;
      });

      await catalogCache?.invalidateTenant(tenant.id);
      auditRecorder?.record?.({
        action: 'product_variant.updated',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'product_variant',
        resource_id: updated.id,
        request_id: requestId,
      });
      return toVariantDto(updated);
    },

    /**
     * AX-043: Schedule variant price (row-locked concurrency protection).
     * Never clobbers current listed price with a future-scheduled or superseded price.
     */
    async scheduleVariantPrice({ tenant, auth, requestId, productId, variantId, body }) {
      const priceEntry = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const variant = await productRepo.findVariantByIdAndProductForUpdate(
          client,
          variantId,
          productId,
        );
        if (!variant) {
          throw new NotFoundError('Product variant not found');
        }

        const conflict = await productRepo.findPriceAtTimestamp(
          client,
          variantId,
          body.effective_from,
        );
        if (conflict) {
          throw new ConflictError(
            'A price entry already exists for this variant at the exact same effective_from timestamp',
            ErrorCodes.PRICE_CONFLICT,
          );
        }

        const inserted = await productRepo.insertPriceHistory(client, {
          variantId,
          amount: body.amount,
          currency: body.currency,
          effectiveFrom: body.effective_from,
        });

        // Only update listed price on variant if this entry is now the latest effective price
        const latestEffective = await productRepo.findLatestEffectivePrice(client, variantId);
        if (latestEffective && latestEffective.id === inserted.id) {
          await productRepo.updateVariant(client, variantId, productId, {
            price: latestEffective.amount,
            currency: latestEffective.currency,
          });
        }

        return inserted;
      });

      await catalogCache?.invalidateTenant(tenant.id);
      auditRecorder?.record?.({
        action: 'product_price.scheduled',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'product_price',
        resource_id: priceEntry.id,
        request_id: requestId,
      });
      return toPriceHistoryDto(priceEntry);
    },
  };
}
