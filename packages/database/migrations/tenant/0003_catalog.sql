-- Axiom OS — Module 02 (Catalog): categories, products, product_variants, product_prices, discounts, reviews
-- Source: AxiomOS_Database_Design_Handbook_Modules_01-07.pdf (pages 14-16, 21-22)
-- Includes mandatory APPROVED AMENDMENT: products.product_type TEXT NOT NULL CHECK (product_type IN ('physical', 'digital'))
-- Provisional status/review uniqueness decisions tracked in docs/decisions/unresolved-decisions.md (DEC-024).

-- 03 / categories
CREATE TABLE IF NOT EXISTS categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  CONSTRAINT chk_categories_name_nonblank CHECK (btrim(name) <> ''),
  CONSTRAINT chk_categories_slug_format CHECK (slug ~ '^[a-z0-9][a-z0-9-]{0,118}[a-z0-9]$')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_categories_slug_lower
  ON categories (lower(slug));

CREATE INDEX IF NOT EXISTS idx_categories_parent_id
  ON categories (parent_id);

-- 04 / products (with approved product_type amendment)
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  description TEXT,
  product_type TEXT NOT NULL,
  CONSTRAINT chk_products_sku_nonblank CHECK (btrim(sku) <> ''),
  CONSTRAINT chk_products_name_nonblank CHECK (btrim(name) <> ''),
  CONSTRAINT chk_products_status CHECK (status IN ('draft', 'active', 'archived')),
  CONSTRAINT chk_products_product_type CHECK (product_type IN ('physical', 'digital'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_products_sku_upper
  ON products (upper(sku));

CREATE INDEX IF NOT EXISTS idx_products_category_id
  ON products (category_id);

CREATE INDEX IF NOT EXISTS idx_products_type_status
  ON products (product_type, status);

CREATE INDEX IF NOT EXISTS idx_products_name_lower
  ON products (lower(name));

-- 05 / product_variants
CREATE TABLE IF NOT EXISTS product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  sku TEXT NOT NULL,
  attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
  price NUMERIC(18,2) NOT NULL,
  currency CHAR(3) NOT NULL,
  CONSTRAINT chk_product_variants_sku_nonblank CHECK (btrim(sku) <> ''),
  CONSTRAINT chk_product_variants_attributes_obj CHECK (jsonb_typeof(attributes) = 'object'),
  CONSTRAINT chk_product_variants_price_nonneg CHECK (price >= 0),
  CONSTRAINT chk_product_variants_currency_iso CHECK (currency ~ '^[A-Z]{3}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_product_variants_sku_upper
  ON product_variants (upper(sku));

CREATE INDEX IF NOT EXISTS idx_product_variants_product_id
  ON product_variants (product_id);

-- 06 / product_prices (immutable price history & scheduled changes)
CREATE TABLE IF NOT EXISTS product_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  amount NUMERIC(18,2) NOT NULL,
  currency CHAR(3) NOT NULL,
  effective_from TIMESTAMPTZ NOT NULL,
  CONSTRAINT chk_product_prices_amount_nonneg CHECK (amount >= 0),
  CONSTRAINT chk_product_prices_currency_iso CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT uq_product_prices_variant_effective UNIQUE (variant_id, effective_from)
);

CREATE INDEX IF NOT EXISTS idx_product_prices_variant_effective_desc
  ON product_prices (variant_id, effective_from DESC);

-- 07 / discounts
CREATE TABLE IF NOT EXISTS discounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL,
  type TEXT NOT NULL,
  value NUMERIC(18,2) NOT NULL,
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  CONSTRAINT chk_discounts_code_nonblank CHECK (btrim(code) <> ''),
  CONSTRAINT chk_discounts_type CHECK (type IN ('fixed', 'percentage')),
  CONSTRAINT chk_discounts_value_pos CHECK (value > 0),
  CONSTRAINT chk_discounts_percentage_max CHECK (type <> 'percentage' OR value <= 100),
  CONSTRAINT chk_discounts_window CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_discounts_code_upper
  ON discounts (upper(code));

-- 16 / reviews
CREATE TABLE IF NOT EXISTS reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  rating INT NOT NULL,
  comment TEXT,
  CONSTRAINT chk_reviews_rating_range CHECK (rating >= 1 AND rating <= 5),
  CONSTRAINT uq_reviews_customer_product UNIQUE (customer_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_reviews_product_id
  ON reviews (product_id);
