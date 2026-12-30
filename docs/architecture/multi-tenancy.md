# Axiom OS — Multi-Tenancy & Schema Isolation Design

## Core Guarantees

1. **Trusted registry lookup only**: Tenant schema names are always resolved from `platform.tenants.schema_name` by `tenant_id` (UUID). Caller headers (`X-Tenant-ID`) or URL params (`:tenantId`) are never used as SQL identifiers.
2. **Identifier validation**: Every schema name must match `^tenant_[a-z0-9_]{3,48}$` and is quoted with safe double-quote escaping (`quoteIdent`) whenever used in DDL or `SET LOCAL search_path`.
3. **Active membership verification**: Before setting tenant context, the API verifies that the authenticated user has an `active` row in `platform.memberships` for the requested tenant and that the tenant status permits access (or the caller holds a valid, non-revoked scoped API key for that tenant).
4. **Transaction-local `search_path`**: Tenant context is ALWAYS applied via `SET LOCAL search_path TO "tenant_...", platform, pg_catalog` inside an explicit PostgreSQL transaction (`BEGIN` ... `COMMIT`/`ROLLBACK`). Because `SET LOCAL` is automatically discarded on transaction end, pooled connections never leak tenant context to subsequent requests.
5. **Defensive reset**: On connection release in `withTenantTransaction`, the helper guarantees `COMMIT`/`ROLLBACK` completes before returning the client to the pool.
6. **Cache, queue, and storage isolation**:
   - Redis cache keys always include `tenant:<tenantId>:` prefix via `@axiom/cache`.
   - BullMQ job payloads include `{ tenantId, correlationId, traceparent }`.
   - Object storage keys always start with `tenants/<tenantId>/` via `@axiom/storage`.
