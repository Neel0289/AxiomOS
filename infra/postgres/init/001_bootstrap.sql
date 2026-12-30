-- Initial bootstrap for local PostgreSQL container.
-- Full schema migrations are managed by scripts/db/migrate-platform.js.
CREATE SCHEMA IF NOT EXISTS platform;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
