import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;
const __dirname = dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = join(__dirname, '..', 'migrations');

const VALID_TENANT_SCHEMA_RE = /^tenant_[a-z0-9_]{3,48}$/;

/**
 * Safely double-quote a validated PostgreSQL identifier.
 * @param {string} ident
 * @returns {string}
 */
export function quoteIdent(ident) {
  if (typeof ident !== 'string' || ident.length === 0 || ident.length > 63) {
    throw new Error('Invalid PostgreSQL identifier length');
  }
  if (!/^[a-z_][a-z0-9_]*$/.test(ident)) {
    throw new Error(`Unsafe PostgreSQL identifier rejected: ${ident}`);
  }
  return `"${ident.replaceAll('"', '""')}"`;
}

/**
 * Validate a tenant schema name resolved from the trusted platform registry.
 * @param {string} schemaName
 * @returns {string}
 */
export function assertValidTenantSchemaName(schemaName) {
  if (typeof schemaName !== 'string' || !VALID_TENANT_SCHEMA_RE.test(schemaName)) {
    throw new Error(`Invalid tenant schema name: ${String(schemaName)}`);
  }
  return schemaName;
}

/**
 * Derive a deterministic, safe PostgreSQL tenant schema name from a business slug and UUID suffix.
 * @param {string} slug
 * @param {string} tenantId
 * @returns {string}
 */
export function deriveTenantSchemaName(slug, tenantId) {
  const cleaned = String(slug)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const shortId = String(tenantId).replace(/-/g, '').slice(0, 8).toLowerCase();
  const base = cleaned.length >= 2 ? cleaned : 'biz';
  const schemaName = `tenant_${base}_${shortId}`;
  return assertValidTenantSchemaName(schemaName);
}

/**
 * Create a PostgreSQL connection pool with bounded timeouts.
 * @param {object} config
 */
export function createPool(config) {
  const pool = new Pool({
    connectionString: config.DATABASE_URL,
    min: config.DATABASE_POOL_MIN ?? 2,
    max: config.DATABASE_POOL_MAX ?? 10,
    idleTimeoutMillis: config.DATABASE_IDLE_TIMEOUT_MS ?? 30000,
    connectionTimeoutMillis: config.DATABASE_CONNECTION_TIMEOUT_MS ?? 5000,
    statement_timeout: config.DATABASE_STATEMENT_TIMEOUT_MS ?? 10000,
    ssl: config.DATABASE_SSL ? { rejectUnauthorized: true } : false,
  });

  return pool;
}

/**
 * Run a callback inside an ACID PostgreSQL transaction on the default (platform) search_path.
 * @template T
 * @param {import('pg').Pool} pool
 * @param {(client: import('pg').PoolClient) => Promise<T>} fn
 * @param {{ isolationLevel?: 'READ COMMITTED' | 'REPEATABLE READ' | 'SERIALIZABLE' }} [opts]
 * @returns {Promise<T>}
 */
export async function withTransaction(pool, fn, opts = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (opts.isolationLevel) {
      await client.query(`SET TRANSACTION ISOLATION LEVEL ${opts.isolationLevel}`);
    }
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve original error
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Run a callback inside an ACID PostgreSQL transaction pinned to a verified tenant schema.
 * Uses SET LOCAL search_path so pooled connections NEVER retain tenant context across requests.
 * @template T
 * @param {import('pg').Pool} pool
 * @param {string} schemaName - Must come from trusted platform.tenants lookup
 * @param {(client: import('pg').PoolClient) => Promise<T>} fn
 * @param {{ isolationLevel?: 'READ COMMITTED' | 'REPEATABLE READ' | 'SERIALIZABLE' }} [opts]
 * @returns {Promise<T>}
 */
export async function withTenantTransaction(pool, schemaName, fn, opts = {}) {
  const safeSchema = assertValidTenantSchemaName(schemaName);
  const quoted = quoteIdent(safeSchema);
  return withTransaction(
    pool,
    async (client) => {
      await client.query(`SET LOCAL search_path TO ${quoted}, platform, pg_catalog`);
      return fn(client);
    },
    opts,
  );
}

/**
 * Check PostgreSQL readiness with a bounded query.
 * @param {import('pg').Pool} pool
 * @returns {Promise<{ ok: boolean, latencyMs: number, error?: string }>}
 */
export async function checkDatabaseHealth(pool) {
  const start = Date.now();
  try {
    await pool.query('SELECT 1 AS ok');
    return { ok: true, latencyMs: Date.now() - start };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Database health check failed',
    };
  }
}

/**
 * Read SQL migration files sorted by filename.
 * @param {string} dir
 */
async function loadMigrationFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile() && e.name.endsWith('.sql'))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  const migrations = [];
  for (const name of files) {
    const sql = await readFile(join(dir, name), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    migrations.push({ version: name, sql, checksum });
  }
  return migrations;
}

/**
 * Run pending platform-schema migrations transactionally.
 * @param {import('pg').Pool} pool
 * @param {{ logger?: { info: Function } }} [opts]
 */
export async function runPlatformMigrations(pool, opts = {}) {
  const migrations = await loadMigrationFiles(join(MIGRATIONS_DIR, 'platform'));
  const client = await pool.connect();
  const applied = [];
  try {
    await client.query('CREATE SCHEMA IF NOT EXISTS platform');
    await client.query(`
      CREATE TABLE IF NOT EXISTS platform.schema_migrations (
        version TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    const existingRes = await client.query(
      'SELECT version, checksum FROM platform.schema_migrations',
    );
    const existing = new Map(existingRes.rows.map((r) => [r.version, r.checksum]));

    for (const m of migrations) {
      if (existing.has(m.version)) {
        if (existing.get(m.version) !== m.checksum) {
          throw new Error(`Platform migration checksum mismatch for ${m.version}`);
        }
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query('SET LOCAL search_path TO platform, pg_catalog');
        await client.query(m.sql);
        await client.query(
          'INSERT INTO platform.schema_migrations (version, checksum) VALUES ($1, $2)',
          [m.version, m.checksum],
        );
        await client.query('COMMIT');
        applied.push(m.version);
        opts.logger?.info?.({ version: m.version, track: 'platform' }, 'Applied migration');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
    return { applied, total: migrations.length };
  } finally {
    client.release();
  }
}

/**
 * Create a tenant schema (if missing) and apply all pending tenant-template migrations.
 * @param {import('pg').Pool} pool
 * @param {string} schemaName - Validated schema name from platform.tenants
 * @param {{ logger?: { info: Function } }} [opts]
 */
export async function runTenantMigrations(pool, schemaName, opts = {}) {
  const safeSchema = assertValidTenantSchemaName(schemaName);
  const quoted = quoteIdent(safeSchema);
  const migrations = await loadMigrationFiles(join(MIGRATIONS_DIR, 'tenant'));
  const client = await pool.connect();
  const applied = [];
  try {
    await client.query(`CREATE SCHEMA IF NOT EXISTS ${quoted}`);
    await client.query(`
      CREATE TABLE IF NOT EXISTS ${quoted}.schema_migrations (
        version TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);
    const existingRes = await client.query(
      `SELECT version, checksum FROM ${quoted}.schema_migrations`,
    );
    const existing = new Map(existingRes.rows.map((r) => [r.version, r.checksum]));

    for (const m of migrations) {
      if (existing.has(m.version)) {
        if (existing.get(m.version) !== m.checksum) {
          throw new Error(`Tenant migration checksum mismatch for ${safeSchema}.${m.version}`);
        }
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(`SET LOCAL search_path TO ${quoted}, platform, pg_catalog`);
        await client.query(m.sql);
        await client.query(
          `INSERT INTO ${quoted}.schema_migrations (version, checksum) VALUES ($1, $2)`,
          [m.version, m.checksum],
        );
        await client.query('COMMIT');
        applied.push(m.version);
        opts.logger?.info?.(
          { schemaName: safeSchema, version: m.version, track: 'tenant' },
          'Applied tenant migration',
        );
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
    return { schemaName: safeSchema, applied, total: migrations.length };
  } finally {
    client.release();
  }
}

/**
 * Provision a brand-new tenant schema safely and verify it exists.
 * @param {import('pg').Pool} pool
 * @param {string} schemaName
 * @param {{ logger?: { info: Function } }} [opts]
 */
export async function provisionTenantSchema(pool, schemaName, opts = {}) {
  return runTenantMigrations(pool, schemaName, opts);
}
