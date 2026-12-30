-- Axiom OS — Module 01: Platform Identity & Registry
-- Source: AxiomOS_Database_Design_Handbook_Modules_01-07.pdf (pages 4-12)
-- Provisional enum CHECK constraints tracked in docs/decisions/unresolved-decisions.md (DEC-005, DEC-006)

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

-- 01 / tenants
CREATE TABLE IF NOT EXISTS platform.tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug VARCHAR(64) NOT NULL UNIQUE,
  schema_name VARCHAR(63) NOT NULL UNIQUE,
  business_name VARCHAR(200) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'provisioning',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_tenants_slug_format CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  CONSTRAINT chk_tenants_schema_name_format CHECK (schema_name ~ '^tenant_[a-z0-9_]{3,48}$'),
  CONSTRAINT chk_tenants_business_name_nonblank CHECK (btrim(business_name) <> ''),
  CONSTRAINT chk_tenants_status CHECK (status IN ('provisioning', 'active', 'suspended', 'archived', 'failed'))
);

-- 02 / users
CREATE TABLE IF NOT EXISTS platform.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email CITEXT NOT NULL UNIQUE,
  password_hash TEXT,
  email_verified_at TIMESTAMPTZ,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_users_status CHECK (status IN ('active', 'suspended', 'disabled'))
);

-- 04 / roles (created before memberships due to FK)
CREATE TABLE IF NOT EXISTS platform.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES platform.tenants(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  is_system BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT chk_roles_name_nonblank CHECK (btrim(name) <> '')
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_roles_global_name
  ON platform.roles (lower(name))
  WHERE tenant_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_roles_tenant_name
  ON platform.roles (tenant_id, lower(name))
  WHERE tenant_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_roles_tenant_id
  ON platform.roles (tenant_id);

-- 05 / permissions
CREATE TABLE IF NOT EXISTS platform.permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(120) NOT NULL UNIQUE,
  description TEXT,
  CONSTRAINT chk_permissions_code_nonblank CHECK (btrim(code) <> '')
);

-- 06 / role_permissions
CREATE TABLE IF NOT EXISTS platform.role_permissions (
  role_id UUID NOT NULL REFERENCES platform.roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES platform.permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

-- 03 / memberships
CREATE TABLE IF NOT EXISTS platform.memberships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES platform.tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES platform.users(id) ON DELETE CASCADE,
  role_id UUID REFERENCES platform.roles(id) ON DELETE SET NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_memberships_tenant_user UNIQUE (tenant_id, user_id),
  CONSTRAINT chk_memberships_status CHECK (status IN ('active', 'suspended', 'removed'))
);

CREATE INDEX IF NOT EXISTS idx_memberships_user_id
  ON platform.memberships (user_id);

CREATE INDEX IF NOT EXISTS idx_memberships_tenant_id
  ON platform.memberships (tenant_id);

-- 07 / sessions
CREATE TABLE IF NOT EXISTS platform.sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES platform.users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id
  ON platform.sessions (user_id);

CREATE INDEX IF NOT EXISTS idx_sessions_refresh_token_hash
  ON platform.sessions (refresh_token_hash);

CREATE INDEX IF NOT EXISTS idx_sessions_expires_at
  ON platform.sessions (expires_at)
  WHERE revoked_at IS NULL;

-- 08 / api_keys
CREATE TABLE IF NOT EXISTS platform.api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES platform.tenants(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES platform.users(id) ON DELETE RESTRICT,
  key_hash TEXT NOT NULL UNIQUE,
  scopes JSONB NOT NULL DEFAULT '[]'::jsonb,
  revoked_at TIMESTAMPTZ,
  CONSTRAINT chk_api_keys_scopes_array CHECK (jsonb_typeof(scopes) = 'array')
);

CREATE INDEX IF NOT EXISTS idx_api_keys_tenant_id
  ON platform.api_keys (tenant_id);

-- 09 / invitations
CREATE TABLE IF NOT EXISTS platform.invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES platform.tenants(id) ON DELETE CASCADE,
  invited_by UUID NOT NULL REFERENCES platform.users(id) ON DELETE RESTRICT,
  role_id UUID REFERENCES platform.roles(id) ON DELETE SET NULL,
  email CITEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_invitations_tenant_email
  ON platform.invitations (tenant_id, email);

CREATE INDEX IF NOT EXISTS idx_invitations_expires_at
  ON platform.invitations (expires_at);
