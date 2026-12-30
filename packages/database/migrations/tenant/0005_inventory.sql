-- Axiom OS — Module 03 (Inventory & Procurement): 10 tables
-- Source: AxiomOS_Database_Design_Handbook_Modules_01-07.pdf (pages 23-28)
-- Includes mandatory APPROVED AMENDMENT: warehouses.address TEXT NOT NULL (nonblank)
-- Cross-domain FKs to product_variants and order_items normalized; approved_by remains
-- a conceptual platform.memberships UUID reference (DEC-021).

-- 01 / warehouses (approved amendment: address TEXT NOT NULL nonblank)
CREATE TABLE IF NOT EXISTS warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  address TEXT NOT NULL,
  CONSTRAINT chk_warehouses_name_nonblank CHECK (btrim(name) <> ''),
  CONSTRAINT chk_warehouses_code_nonblank CHECK (btrim(code) <> ''),
  CONSTRAINT chk_warehouses_address_nonblank CHECK (btrim(address) <> '')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_warehouses_code_upper
  ON warehouses (upper(code));

-- 02 / inventory_items
CREATE TABLE IF NOT EXISTS inventory_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  on_hand INT NOT NULL DEFAULT 0,
  reserved INT NOT NULL DEFAULT 0,
  version INT NOT NULL DEFAULT 1,
  CONSTRAINT uq_inventory_items_warehouse_variant UNIQUE (warehouse_id, variant_id),
  CONSTRAINT chk_inventory_items_on_hand_nonneg CHECK (on_hand >= 0),
  CONSTRAINT chk_inventory_items_reserved_nonneg CHECK (reserved >= 0),
  CONSTRAINT chk_inventory_items_reserved_le_on_hand CHECK (reserved <= on_hand),
  CONSTRAINT chk_inventory_items_version_pos CHECK (version >= 1)
);

CREATE INDEX IF NOT EXISTS idx_inventory_items_variant_id
  ON inventory_items (variant_id);

-- 03 / stock_reservations
CREATE TABLE IF NOT EXISTS stock_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
  quantity INT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  expires_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT chk_stock_reservations_qty_pos CHECK (quantity > 0),
  CONSTRAINT chk_stock_reservations_status CHECK (status IN ('active', 'fulfilled', 'released', 'expired')),
  CONSTRAINT uq_stock_reservations_item_order_item UNIQUE (inventory_item_id, order_item_id)
);

CREATE INDEX IF NOT EXISTS idx_stock_reservations_expiry
  ON stock_reservations (status, expires_at)
  WHERE status = 'active';

-- 05 / suppliers
CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  CONSTRAINT chk_suppliers_name_nonblank CHECK (btrim(name) <> ''),
  CONSTRAINT chk_suppliers_status CHECK (status IN ('active', 'inactive'))
);

-- 06 / purchase_orders
CREATE TABLE IF NOT EXISTS purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'draft',
  ordered_at TIMESTAMPTZ,
  CONSTRAINT chk_purchase_orders_status CHECK (status IN ('draft', 'submitted', 'partially_received', 'received', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS idx_purchase_orders_supplier_id
  ON purchase_orders (supplier_id);

-- 07 / purchase_order_items
CREATE TABLE IF NOT EXISTS purchase_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  quantity INT NOT NULL,
  unit_cost NUMERIC(18,2) NOT NULL,
  CONSTRAINT chk_po_items_qty_pos CHECK (quantity > 0),
  CONSTRAINT chk_po_items_unit_cost_nonneg CHECK (unit_cost >= 0)
);

CREATE INDEX IF NOT EXISTS idx_po_items_po_id
  ON purchase_order_items (purchase_order_id);

-- 04 / stock_movements (immutable audit trail; references purchase_order_items)
CREATE TABLE IF NOT EXISTS stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  order_item_id UUID REFERENCES order_items(id) ON DELETE RESTRICT,
  purchase_order_item_id UUID REFERENCES purchase_order_items(id) ON DELETE RESTRICT,
  quantity_delta INT NOT NULL,
  reason TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_stock_movements_delta_nonzero CHECK (quantity_delta <> 0),
  CONSTRAINT chk_stock_movements_reason_nonblank CHECK (btrim(reason) <> '')
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_item_occurred
  ON stock_movements (inventory_item_id, occurred_at DESC);

-- 08 / goods_receipts
CREATE TABLE IF NOT EXISTS goods_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_goods_receipts_po_id
  ON goods_receipts (purchase_order_id);

-- 09 / goods_receipt_items
CREATE TABLE IF NOT EXISTS goods_receipt_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  goods_receipt_id UUID NOT NULL REFERENCES goods_receipts(id) ON DELETE RESTRICT,
  purchase_order_item_id UUID NOT NULL REFERENCES purchase_order_items(id) ON DELETE RESTRICT,
  quantity_received INT NOT NULL,
  CONSTRAINT chk_goods_receipt_items_qty_pos CHECK (quantity_received > 0)
);

-- 10 / stock_adjustments (approved_by is NULL while pending; conceptual platform.memberships UUID)
CREATE TABLE IF NOT EXISTS stock_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  quantity_delta INT NOT NULL,
  reason TEXT NOT NULL,
  approved_by UUID,
  CONSTRAINT chk_stock_adjustments_delta_nonzero CHECK (quantity_delta <> 0),
  CONSTRAINT chk_stock_adjustments_reason_nonblank CHECK (btrim(reason) <> '')
);

CREATE INDEX IF NOT EXISTS idx_stock_adjustments_item_id
  ON stock_adjustments (inventory_item_id);
