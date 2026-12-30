-- Axiom OS — Module 02 (Customers): customers & customer_addresses
-- Source: AxiomOS_Database_Design_Handbook_Modules_01-07.pdf (pages 13-14)
-- Applied per tenant schema via scripts/db/migrate-tenant.js and tenant provisioning.
-- Provisional status enum tracked in docs/decisions/unresolved-decisions.md (DEC-023).

-- 01 / customers
CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  first_name TEXT NOT NULL,
  last_name TEXT,
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  CONSTRAINT chk_customers_email_nonblank CHECK (btrim(email) <> ''),
  CONSTRAINT chk_customers_first_name_nonblank CHECK (btrim(first_name) <> ''),
  CONSTRAINT chk_customers_status CHECK (status IN ('active', 'inactive', 'blocked'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_email_lower
  ON customers (lower(email));

CREATE INDEX IF NOT EXISTS idx_customers_status
  ON customers (status);

-- 02 / customer_addresses
CREATE TABLE IF NOT EXISTS customer_addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  line1 TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT,
  postal_code TEXT,
  country_code CHAR(2) NOT NULL,
  CONSTRAINT chk_customer_addresses_line1_nonblank CHECK (btrim(line1) <> ''),
  CONSTRAINT chk_customer_addresses_city_nonblank CHECK (btrim(city) <> ''),
  CONSTRAINT chk_customer_addresses_country_code CHECK (country_code ~ '^[A-Z]{2}$')
);

CREATE INDEX IF NOT EXISTS idx_customer_addresses_customer_id
  ON customer_addresses (customer_id);
