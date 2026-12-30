import {
  BusinessRuleError,
  ConflictError,
  ErrorCodes,
  NotFoundError,
  ServiceUnavailableError,
  fromMinorUnits,
  toMinorUnits,
} from '@axiom/contracts';
import { withTenantTransaction } from '@axiom/database';
import { toCartDto, toCartItemDto } from './cart.dto.js';
import { toOrderDto } from '../orders/order.dto.js';

/**
 * Compute discount deduction using exact BigInt minor-unit arithmetic (zero floats).
 */
function calculateDiscountMinor(subtotalMinor, discount) {
  if (!discount) return 0n;
  if (discount.type === 'fixed') {
    const fixedMinor = toMinorUnits(discount.value);
    return fixedMinor > subtotalMinor ? subtotalMinor : fixedMinor;
  }
  // percentage: value is "XX.YY", so basis points = value * 100 (denominator = 10000)
  const bps = toMinorUnits(discount.value);
  const raw = (subtotalMinor * bps) / 10000n;
  return raw > subtotalMinor ? subtotalMinor : raw;
}

/**
 * Cart & Checkout Service (AX-049..AX-054).
 * Uses `inventoryPort` boundary so Phase 4 NEVER fabricates fake stock reservations
 * for physical products before Phase 5 implements real inventory locking.
 */
export function createCartService({
  pool,
  cartRepo,
  orderRepo,
  customerRepo,
  addressRepo,
  discountRepo,
  inventoryPort,
  config,
  auditRecorder,
}) {
  const nextExpiryIso = () =>
    new Date(Date.now() + (config.CART_EXPIRY_TTL_SECONDS ?? 86400) * 1000).toISOString();

  function assertCartActiveAndUnexpired(cart) {
    if (cart.status !== 'active') {
      throw new ConflictError(`Cart is ${cart.status}`, ErrorCodes.INVALID_STATE_TRANSITION);
    }
    if (cart.expires_at && new Date(cart.expires_at).getTime() <= Date.now()) {
      throw new ConflictError('Cart has expired', ErrorCodes.CART_EXPIRED);
    }
  }

  return {
    /** AX-049: Create cart (server-managed created_at, last_activity_at, expires_at) */
    async createCart({ tenant, auth, requestId, customer_id: customerId }) {
      const cart = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        if (customerId) {
          const customer = await customerRepo.findById(client, customerId);
          if (!customer) {
            throw new BusinessRuleError('Customer not found in this tenant');
          }
        }
        return cartRepo.createCart(client, {
          customerId: customerId ?? null,
          expiresAt: nextExpiryIso(),
        });
      });

      auditRecorder?.record?.({
        action: 'cart.created',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'cart',
        resource_id: cart.id,
        request_id: requestId,
      });
      return toCartDto(cart, []);
    },

    /** AX-050: Read cart with items (does NOT mutate last_activity_at) */
    async getCart({ tenant, cartId }) {
      return withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const cart = await cartRepo.findCartById(client, cartId);
        if (!cart) {
          throw new NotFoundError('Cart not found');
        }
        const items = await cartRepo.listCartItemsWithVariant(client, cartId);
        return toCartDto(cart, items);
      });
    },

    /** AX-051: Add product variant to cart (updates last_activity_at & expires_at) */
    async addItem({ tenant, cartId, variant_id: variantId, quantity }) {
      return withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const cart = await cartRepo.findCartByIdForUpdate(client, cartId);
        if (!cart) {
          throw new NotFoundError('Cart not found');
        }
        assertCartActiveAndUnexpired(cart);

        const variant = await cartRepo.findVariantWithPrice(client, variantId);
        if (!variant || variant.product_status !== 'active') {
          throw new BusinessRuleError('Product variant is not available for purchase');
        }

        const authoritativePrice = variant.effective_amount ?? variant.listed_price;
        const item = await cartRepo.upsertCartItem(client, {
          cartId,
          variantId,
          quantity,
          unitPriceSnapshot: authoritativePrice,
        });
        await cartRepo.touchCartActivity(client, cartId, nextExpiryIso());
        return toCartItemDto({
          ...item,
          product_id: variant.product_id,
          product_type: variant.product_type,
          sku: variant.sku,
          currency: variant.effective_currency ?? variant.currency,
        });
      });
    },

    /** AX-052: Update cart item quantity (updates last_activity_at & expires_at) */
    async updateItem({ tenant, cartId, itemId, quantity }) {
      return withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const cart = await cartRepo.findCartByIdForUpdate(client, cartId);
        if (!cart) {
          throw new NotFoundError('Cart not found');
        }
        assertCartActiveAndUnexpired(cart);

        const updated = await cartRepo.updateCartItemQuantity(client, cartId, itemId, quantity);
        if (!updated) {
          throw new NotFoundError('Cart item not found');
        }
        await cartRepo.touchCartActivity(client, cartId, nextExpiryIso());
        return toCartItemDto(updated);
      });
    },

    /** AX-053: Remove cart item (updates last_activity_at & expires_at) */
    async removeItem({ tenant, cartId, itemId }) {
      await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const cart = await cartRepo.findCartByIdForUpdate(client, cartId);
        if (!cart) {
          throw new NotFoundError('Cart not found');
        }
        assertCartActiveAndUnexpired(cart);

        const removed = await cartRepo.deleteCartItem(client, cartId, itemId);
        if (!removed) {
          throw new NotFoundError('Cart item not found');
        }
        await cartRepo.touchCartActivity(client, cartId, nextExpiryIso());
      });
    },

    /**
     * AX-054: Checkout cart into an authoritative order transactionally.
     * - Recomputes authoritative prices from PostgreSQL (ignores cart snapshot).
     * - Digital-only orders require NO shipping address and NO physical inventory reservation.
     * - Physical / mixed orders require a valid customer-owned shipping address AND real
     *   inventory reservation via `inventoryPort` (returns 503 if Phase 5 adapter is absent).
     */
    async checkoutCart({
      tenant,
      auth,
      requestId,
      cartId,
      customer_id: customerId,
      shipping_address_id: shippingAddressId,
      discount_code: discountCode,
    }) {
      const orderDto = await withTenantTransaction(pool, tenant.schema_name, async (client) => {
        const cart = await cartRepo.findCartByIdForUpdate(client, cartId);
        if (!cart) {
          throw new NotFoundError('Cart not found');
        }
        assertCartActiveAndUnexpired(cart);

        if (cart.customer_id && cart.customer_id !== customerId) {
          throw new BusinessRuleError('Customer does not match cart owner');
        }

        const customer = await customerRepo.findById(client, customerId);
        if (!customer) {
          throw new BusinessRuleError('Customer not found in this tenant');
        }

        const cartItems = await cartRepo.listCartItemsWithVariant(client, cartId);
        if (cartItems.length === 0) {
          throw new BusinessRuleError('Cannot checkout an empty cart', ErrorCodes.CART_EMPTY);
        }

        // Determine physical vs digital & recompute authoritative totals in BigInt minor units
        let requiresShipping = false;
        let currency = null;
        let subtotalMinor = 0n;
        const preparedLines = [];

        for (const item of cartItems) {
          if (item.product_status !== 'active') {
            throw new BusinessRuleError(`Product variant ${item.sku} is no longer active`);
          }
          if (item.product_type === 'physical') {
            requiresShipping = true;
          }
          const lineCurrency = String(item.effective_currency ?? item.currency)
            .trim()
            .toUpperCase();
          if (currency === null) {
            currency = lineCurrency;
          } else if (currency !== lineCurrency) {
            throw new BusinessRuleError('All items in a checkout must share the same currency');
          }

          const unitPriceStr = String(item.effective_amount ?? item.listed_price);
          const unitMinor = toMinorUnits(unitPriceStr);
          subtotalMinor += unitMinor * BigInt(item.quantity);
          preparedLines.push({
            variantId: item.variant_id,
            productType: item.product_type,
            quantity: item.quantity,
            unitPrice: fromMinorUnits(unitMinor),
            taxAmount: '0.00',
          });
        }

        // Physical / mixed orders MUST provide a valid shipping address owned by customer
        let verifiedShippingAddressId = null;
        if (requiresShipping) {
          if (!shippingAddressId) {
            throw new BusinessRuleError(
              'A shipping address is required for orders containing physical products',
              ErrorCodes.SHIPPING_ADDRESS_REQUIRED,
            );
          }
          const address = await addressRepo.findByIdAndCustomer(
            client,
            shippingAddressId,
            customerId,
          );
          if (!address) {
            throw new BusinessRuleError('Shipping address not found for this customer');
          }
          verifiedShippingAddressId = address.id;
        } else if (shippingAddressId) {
          const address = await addressRepo.findByIdAndCustomer(
            client,
            shippingAddressId,
            customerId,
          );
          if (!address) {
            throw new BusinessRuleError('Shipping address not found for this customer');
          }
          verifiedShippingAddressId = address.id;
        }

        // Optional discount validation (authoritative DB read)
        let discount = null;
        if (discountCode) {
          const found = await discountRepo.findByCode(client, discountCode);
          if (!found) {
            throw new BusinessRuleError('Invalid discount code');
          }
          const full = await discountRepo.findById(client, found.id);
          const now = Date.now();
          if (full.starts_at && new Date(full.starts_at).getTime() > now) {
            throw new BusinessRuleError('Discount code is not active yet');
          }
          if (full.ends_at && new Date(full.ends_at).getTime() < now) {
            throw new BusinessRuleError('Discount code has expired');
          }
          discount = full;
        }

        const discountMinor = calculateDiscountMinor(subtotalMinor, discount);
        const totalMinor = subtotalMinor - discountMinor;

        // Enforce real inventory reservation boundary for physical items BEFORE committing order
        const physicalLines = preparedLines.filter((l) => l.productType === 'physical');
        if (physicalLines.length > 0 && !inventoryPort?.isAvailable) {
          throw new ServiceUnavailableError(
            'Physical checkout is blocked until Phase 5 Inventory reservation service is enabled',
            ErrorCodes.INVENTORY_RESERVATION_UNAVAILABLE,
          );
        }

        const order = await orderRepo.createOrder(client, {
          customerId,
          shippingAddressId: verifiedShippingAddressId,
          discountId: discount?.id ?? null,
          currency,
          totalAmount: fromMinorUnits(totalMinor),
        });

        const orderItems = [];
        for (const line of preparedLines) {
          const createdLine = await orderRepo.createOrderItem(client, {
            orderId: order.id,
            variantId: line.variantId,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            taxAmount: line.taxAmount,
          });
          orderItems.push({ ...createdLine, product_type: line.productType });
        }

        if (physicalLines.length > 0) {
          const physicalOrderItems = orderItems.filter((oi) => oi.product_type === 'physical');
          await inventoryPort.reserveForOrderItems(client, {
            tenant,
            orderId: order.id,
            items: physicalOrderItems,
          });
        }

        await cartRepo.markCartCheckedOut(client, cartId);
        return toOrderDto(order, orderItems, []);
      });

      auditRecorder?.record?.({
        action: 'order.placed',
        actor_user_id: auth.userId,
        tenant_id: tenant.id,
        resource_type: 'order',
        resource_id: orderDto.id,
        request_id: requestId,
      });

      return orderDto;
    },
  };
}
