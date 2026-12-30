-- Axiom OS — Module 02 (Orders): carts, cart_items, orders, order_items, shipments, shipment_items, returns, return_items
-- Source: AxiomOS_Database_Design_Handbook_Modules_01-07.pdf (pages 17-21)
-- Includes mandatory APPROVED AMENDMENTS:
--   1. carts.created_at TIMESTAMPTZ NOT NULL (server generated)
--   2. carts.last_activity_at TIMESTAMPTZ NOT NULL (server maintained)
--   3. carts.expires_at TIMESTAMPTZ (retained; policy TTL tracked in DEC-016)
--   4. shipments.carrier TEXT NOT NULL (nonblank; tracking_number stays optional at creation)
--   5. returns.reason TEXT NOT NULL (nonblank)
-- Provisional state enums & guest-cart/shipping-snapshot gaps tracked in DEC-013, DEC-014, DEC-016, DEC-025.

-- 08 / carts
CREATE TABLE IF NOT EXISTS carts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  CONSTRAINT chk_carts_status CHECK (status IN ('active', 'checked_out', 'expired', 'abandoned'))
);

CREATE INDEX IF NOT EXISTS idx_carts_customer_id
  ON carts (customer_id);

CREATE INDEX IF NOT EXISTS idx_carts_expiry
  ON carts (status, expires_at)
  WHERE status = 'active' AND expires_at IS NOT NULL;

-- 09 / cart_items
CREATE TABLE IF NOT EXISTS cart_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id UUID NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  quantity INT NOT NULL,
  unit_price_snapshot NUMERIC(18,2) NOT NULL,
  CONSTRAINT chk_cart_items_quantity_pos CHECK (quantity > 0),
  CONSTRAINT chk_cart_items_price_nonneg CHECK (unit_price_snapshot >= 0),
  CONSTRAINT uq_cart_items_cart_variant UNIQUE (cart_id, variant_id)
);

CREATE INDEX IF NOT EXISTS idx_cart_items_cart_id
  ON cart_items (cart_id);

-- 10 / orders
CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  shipping_address_id UUID REFERENCES customer_addresses(id) ON DELETE RESTRICT,
  discount_id UUID REFERENCES discounts(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  currency CHAR(3) NOT NULL,
  total_amount NUMERIC(18,2) NOT NULL,
  placed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_orders_status CHECK (status IN ('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled')),
  CONSTRAINT chk_orders_currency_iso CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT chk_orders_total_nonneg CHECK (total_amount >= 0)
);

CREATE INDEX IF NOT EXISTS idx_orders_customer_id
  ON orders (customer_id);

CREATE INDEX IF NOT EXISTS idx_orders_shipping_address_id
  ON orders (shipping_address_id);

CREATE INDEX IF NOT EXISTS idx_orders_status_placed
  ON orders (status, placed_at DESC);

-- 11 / order_items
CREATE TABLE IF NOT EXISTS order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  quantity INT NOT NULL,
  unit_price NUMERIC(18,2) NOT NULL,
  tax_amount NUMERIC(18,2) NOT NULL DEFAULT 0.00,
  CONSTRAINT chk_order_items_quantity_pos CHECK (quantity > 0),
  CONSTRAINT chk_order_items_unit_price_nonneg CHECK (unit_price >= 0),
  CONSTRAINT chk_order_items_tax_nonneg CHECK (tax_amount >= 0)
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id
  ON order_items (order_id);

-- 12 / shipments (approved amendment: carrier TEXT NOT NULL nonblank)
CREATE TABLE IF NOT EXISTS shipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  tracking_number TEXT,
  carrier TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  CONSTRAINT chk_shipments_carrier_nonblank CHECK (btrim(carrier) <> ''),
  CONSTRAINT chk_shipments_status CHECK (status IN ('pending', 'packed', 'in_transit', 'delivered', 'failed', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS idx_shipments_order_id
  ON shipments (order_id);

-- 13 / shipment_items
CREATE TABLE IF NOT EXISTS shipment_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shipment_id UUID NOT NULL REFERENCES shipments(id) ON DELETE RESTRICT,
  order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  quantity INT NOT NULL,
  CONSTRAINT chk_shipment_items_quantity_pos CHECK (quantity > 0)
);

CREATE INDEX IF NOT EXISTS idx_shipment_items_shipment_id
  ON shipment_items (shipment_id);

CREATE INDEX IF NOT EXISTS idx_shipment_items_order_item_id
  ON shipment_items (order_item_id);

-- 14 / returns (approved amendment: reason TEXT NOT NULL nonblank)
CREATE TABLE IF NOT EXISTS returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'requested',
  reason TEXT NOT NULL,
  CONSTRAINT chk_returns_reason_nonblank CHECK (btrim(reason) <> ''),
  CONSTRAINT chk_returns_status CHECK (status IN ('requested', 'approved', 'rejected', 'received', 'refunded', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS idx_returns_order_id
  ON returns (order_id);

CREATE INDEX IF NOT EXISTS idx_returns_customer_id
  ON returns (customer_id);

-- 15 / return_items
CREATE TABLE IF NOT EXISTS return_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id UUID NOT NULL REFERENCES returns(id) ON DELETE RESTRICT,
  order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  quantity INT NOT NULL,
  CONSTRAINT chk_return_items_quantity_pos CHECK (quantity > 0)
);

CREATE INDEX IF NOT EXISTS idx_return_items_return_id
  ON return_items (return_id);

CREATE INDEX IF NOT EXISTS idx_return_items_order_item_id
  ON return_items (order_item_id);
