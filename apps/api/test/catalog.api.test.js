import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadConfig } from '@axiom/config';
import { MIGRATIONS_DIR, deriveTenantSchemaName } from '@axiom/database';
import { signAccessToken } from '@axiom/security';
import { buildTestEnv, startTestServer } from '@axiom/testing';
import { buildContainer } from '../src/bootstrap/index.js';
import { createApp } from '../src/app.js';

function createMemoryCache() {
  const store = new Map();
  let gets = 0;
  let sets = 0;
  let failMode = false;
  return {
    keyPrefix: 'axiom:test:cache:',
    stats: () => ({ gets, sets, size: store.size }),
    setFailMode(v) {
      failMode = v;
    },
    async getJson(k) {
      gets += 1;
      if (failMode) return null;
      const val = store.get(k);
      return val !== undefined ? JSON.parse(val) : null;
    },
    async setJson(k, v) {
      sets += 1;
      if (failMode) return;
      store.set(k, JSON.stringify(v));
    },
    async del(k) {
      store.delete(k);
    },
    async health() {
      return { ok: !failMode, latencyMs: 1 };
    },
    async close() {},
  };
}

function createCatalogMockPool() {
  const tenantAId = '11111111-1111-4111-8111-111111111111';
  const tenantBId = '22222222-2222-4222-8222-222222222222';
  const schemaA = deriveTenantSchemaName('acme', tenantAId);
  const schemaB = deriveTenantSchemaName('beta', tenantBId);
  const userAId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const customerAId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

  const tenants = new Map([
    [
      tenantAId,
      {
        id: tenantAId,
        slug: 'acme',
        schema_name: schemaA,
        business_name: 'Acme',
        status: 'active',
      },
    ],
    [
      tenantBId,
      {
        id: tenantBId,
        slug: 'beta',
        schema_name: schemaB,
        business_name: 'Beta',
        status: 'suspended',
      },
    ],
  ]);

  const memberships = [
    { id: randomUUID(), tenant_id: tenantAId, user_id: userAId, role_id: null, status: 'active' },
  ];

  const schemas = {
    [schemaA]: {
      customers: new Map([
        [
          customerAId,
          { id: customerAId, email: 'buyer@acme.test', first_name: 'Buyer', status: 'active' },
        ],
      ]),
      categories: new Map(),
      products: new Map(),
      variants: new Map(),
      prices: [],
      discounts: new Map(),
      reviews: new Map(),
    },
    [schemaB]: {
      customers: new Map(),
      categories: new Map(),
      products: new Map(),
      variants: new Map(),
      prices: [],
      discounts: new Map(),
      reviews: new Map(),
    },
  };

  function latestEffective(store, variantId) {
    const now = Date.now();
    const eligible = store.prices
      .filter((p) => p.variant_id === variantId && new Date(p.effective_from).getTime() <= now)
      .sort((a, b) => new Date(b.effective_from).getTime() - new Date(a.effective_from).getTime());
    return eligible[0] || null;
  }

  function makeClient() {
    let activeSchema = null;

    async function query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK') {
        if (s !== 'BEGIN') activeSchema = null;
        return { rows: [], rowCount: 0 };
      }
      if (s.startsWith('SET LOCAL search_path TO')) {
        const match = s.match(/SET LOCAL search_path TO "([^"]+)"/);
        activeSchema = match?.[1] || null;
        return { rows: [], rowCount: 0 };
      }
      if (s.includes("FROM platform.tenants WHERE id = $1 AND status = 'active'")) {
        const t = tenants.get(params[0]);
        return {
          rows: t && t.status === 'active' ? [t] : [],
          rowCount: t && t.status === 'active' ? 1 : 0,
        };
      }
      if (s.includes('FROM platform.tenants WHERE id = $1')) {
        const t = tenants.get(params[0]);
        return { rows: t ? [t] : [], rowCount: t ? 1 : 0 };
      }
      if (s.includes('FROM platform.memberships m LEFT JOIN platform.roles r')) {
        const m = memberships.find((x) => x.tenant_id === params[0] && x.user_id === params[1]);
        return { rows: m ? [{ ...m, role_name: null }] : [], rowCount: m ? 1 : 0 };
      }

      const store = schemas[activeSchema];
      if (!store) throw new Error(`Missing tenant search_path for SQL: ${s}`);

      // categories
      if (s.includes('FROM categories ORDER BY')) {
        return {
          rows: [...store.categories.values()].slice(0, params[0] || 100),
          rowCount: store.categories.size,
        };
      }
      if (s.includes('FROM categories WHERE id = $1')) {
        const r = store.categories.get(params[0]);
        return { rows: r ? [r] : [], rowCount: r ? 1 : 0 };
      }
      if (s.includes('FROM categories WHERE lower(slug) = lower($1)')) {
        const r = [...store.categories.values()].find(
          (c) => c.slug.toLowerCase() === String(params[0]).toLowerCase(),
        );
        return { rows: r ? [r] : [], rowCount: r ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO categories')) {
        const row = { id: randomUUID(), parent_id: params[0], name: params[1], slug: params[2] };
        store.categories.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.startsWith('UPDATE categories SET')) {
        const row = store.categories.get(params[0]);
        if (!row) return { rows: [], rowCount: 0 };
        const mName = s.match(/name = \$(\d+)/);
        const mSlug = s.match(/slug = \$(\d+)/);
        const mParent = s.match(/parent_id = \$(\d+)/);
        if (mName) row.name = params[Number(mName[1]) - 1];
        if (mSlug) row.slug = params[Number(mSlug[1]) - 1];
        if (mParent) row.parent_id = params[Number(mParent[1]) - 1];
        return { rows: [row], rowCount: 1 };
      }

      // products
      if (
        s.startsWith('SELECT p.id, p.category_id, c.name AS category_name') &&
        s.includes('ORDER BY')
      ) {
        let rows = [...store.products.values()].map((p) => ({
          ...p,
          category_name: p.category_id ? (store.categories.get(p.category_id)?.name ?? null) : null,
        }));
        const mType = s.match(/p\.product_type = \$(\d+)/);
        const mStatus = s.match(/p\.status = \$(\d+)/);
        const mCat = s.match(/p\.category_id = \$(\d+)/);
        const mLike = s.match(/lower\(p\.name\) LIKE \$(\d+)/);
        const mLimit = s.match(/LIMIT \$(\d+)/);
        if (mType) rows = rows.filter((r) => r.product_type === params[Number(mType[1]) - 1]);
        if (mStatus) rows = rows.filter((r) => r.status === params[Number(mStatus[1]) - 1]);
        if (mCat) rows = rows.filter((r) => r.category_id === params[Number(mCat[1]) - 1]);
        if (mLike) {
          const needle = String(params[Number(mLike[1]) - 1]).replace(/%/g, '');
          rows = rows.filter(
            (r) => r.name.toLowerCase().includes(needle) || r.sku.toLowerCase().includes(needle),
          );
        }
        return {
          rows: rows.slice(0, mLimit ? Number(params[Number(mLimit[1]) - 1]) : 26),
          rowCount: rows.length,
        };
      }
      if (
        s.startsWith('SELECT p.id, p.category_id, c.name AS category_name') &&
        s.includes('WHERE p.id = $1')
      ) {
        const p = store.products.get(params[0]);
        if (!p) return { rows: [], rowCount: 0 };
        return {
          rows: [
            {
              ...p,
              category_name: p.category_id
                ? (store.categories.get(p.category_id)?.name ?? null)
                : null,
            },
          ],
          rowCount: 1,
        };
      }
      if (s.includes('FROM products WHERE upper(sku) = upper($1)')) {
        const r = [...store.products.values()].find(
          (p) => p.sku.toUpperCase() === String(params[0]).toUpperCase(),
        );
        return { rows: r ? [r] : [], rowCount: r ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO products')) {
        const row = {
          id: randomUUID(),
          category_id: params[0],
          sku: params[1],
          name: params[2],
          product_type: params[3],
          status: params[4],
          description: params[5],
        };
        store.products.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.startsWith('UPDATE products SET')) {
        const row = store.products.get(params[0]);
        if (!row) return { rows: [], rowCount: 0 };
        const mType = s.match(/product_type = \$(\d+)/);
        const mName = s.match(/name = \$(\d+)/);
        const mStatus = s.match(/status = \$(\d+)/);
        if (mType) row.product_type = params[Number(mType[1]) - 1];
        if (mName) row.name = params[Number(mName[1]) - 1];
        if (mStatus) row.status = params[Number(mStatus[1]) - 1];
        return { rows: [row], rowCount: 1 };
      }

      // product_variants
      if (s.includes('FROM product_variants v LEFT JOIN LATERAL')) {
        const ids = new Set(params[0]);
        const rows = [...store.variants.values()]
          .filter((v) => ids.has(v.product_id))
          .map((v) => {
            const eff = latestEffective(store, v.id);
            return {
              ...v,
              effective_amount: eff?.amount ?? null,
              effective_currency: eff?.currency ?? null,
              effective_from: eff?.effective_from ?? null,
            };
          });
        return { rows, rowCount: rows.length };
      }
      if (s.includes('FROM product_variants WHERE id = $1 AND product_id = $2 FOR UPDATE')) {
        const v = store.variants.get(params[0]);
        if (!v || v.product_id !== params[1]) return { rows: [], rowCount: 0 };
        return { rows: [{ ...v }], rowCount: 1 };
      }
      if (s.includes('FROM product_variants WHERE upper(sku) = upper($1)')) {
        const v = [...store.variants.values()].find(
          (x) => x.sku.toUpperCase() === String(params[0]).toUpperCase(),
        );
        return { rows: v ? [v] : [], rowCount: v ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO product_variants')) {
        const row = {
          id: randomUUID(),
          product_id: params[0],
          sku: params[1],
          attributes: JSON.parse(params[2]),
          price: params[3],
          currency: params[4],
        };
        store.variants.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.startsWith('UPDATE product_variants SET')) {
        const v = store.variants.get(params[0]);
        if (!v || v.product_id !== params[1]) return { rows: [], rowCount: 0 };
        const mPrice = s.match(/price = \$(\d+)/);
        const mCurr = s.match(/currency = \$(\d+)/);
        const mSku = s.match(/sku = \$(\d+)/);
        const mAttr = s.match(/attributes = \$(\d+)/);
        if (mPrice) v.price = params[Number(mPrice[1]) - 1];
        if (mCurr) v.currency = params[Number(mCurr[1]) - 1];
        if (mSku) v.sku = params[Number(mSku[1]) - 1];
        if (mAttr) v.attributes = JSON.parse(params[Number(mAttr[1]) - 1]);
        return { rows: [{ ...v }], rowCount: 1 };
      }

      // product_prices
      if (s.includes('FROM product_prices WHERE variant_id = ANY')) {
        const ids = new Set(params[0]);
        const rows = store.prices
          .filter((p) => ids.has(p.variant_id))
          .sort(
            (a, b) => new Date(b.effective_from).getTime() - new Date(a.effective_from).getTime(),
          );
        return { rows, rowCount: rows.length };
      }
      if (s.includes('FROM product_prices WHERE variant_id = $1 AND effective_from = $2')) {
        const ts = new Date(params[1]).getTime();
        const hit = store.prices.find(
          (p) => p.variant_id === params[0] && new Date(p.effective_from).getTime() === ts,
        );
        return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO product_prices')) {
        const row = {
          id: randomUUID(),
          variant_id: params[0],
          amount: params[1],
          currency: params[2],
          effective_from: params[3],
        };
        store.prices.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.includes('FROM product_prices WHERE variant_id = $1 AND effective_from <= now()')) {
        const eff = latestEffective(store, params[0]);
        return { rows: eff ? [eff] : [], rowCount: eff ? 1 : 0 };
      }

      // discounts
      if (s.includes('FROM discounts ORDER BY')) {
        return {
          rows: [...store.discounts.values()].slice(0, params[0] || 50),
          rowCount: store.discounts.size,
        };
      }
      if (s.includes('FROM discounts WHERE id = $1')) {
        const d = store.discounts.get(params[0]);
        return { rows: d ? [d] : [], rowCount: d ? 1 : 0 };
      }
      if (s.includes('FROM discounts WHERE upper(code) = upper($1)')) {
        const d = [...store.discounts.values()].find(
          (x) => x.code.toUpperCase() === String(params[0]).toUpperCase(),
        );
        return { rows: d ? [d] : [], rowCount: d ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO discounts')) {
        const row = {
          id: randomUUID(),
          code: params[0],
          type: params[1],
          value: params[2],
          starts_at: params[3],
          ends_at: params[4],
        };
        store.discounts.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.startsWith('UPDATE discounts SET')) {
        const d = store.discounts.get(params[0]);
        if (!d) return { rows: [], rowCount: 0 };
        const mVal = s.match(/value = \$(\d+)/);
        const mType = s.match(/type = \$(\d+)/);
        if (mVal) d.value = params[Number(mVal[1]) - 1];
        if (mType) d.type = params[Number(mType[1]) - 1];
        return { rows: [d], rowCount: 1 };
      }

      // customers (for review FK verification)
      if (s.includes('FROM customers WHERE id = $1')) {
        const c = store.customers.get(params[0]);
        return { rows: c ? [c] : [], rowCount: c ? 1 : 0 };
      }

      // reviews
      if (s.includes('FROM reviews WHERE product_id = $1')) {
        const rows = [...store.reviews.values()].filter((r) => r.product_id === params[0]);
        return { rows: rows.slice(0, params[1] || 50), rowCount: rows.length };
      }
      if (s.includes('FROM reviews WHERE customer_id = $1 AND product_id = $2')) {
        const hit = [...store.reviews.values()].find(
          (r) => r.customer_id === params[0] && r.product_id === params[1],
        );
        return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO reviews')) {
        const row = {
          id: randomUUID(),
          customer_id: params[0],
          product_id: params[1],
          rating: params[2],
          comment: params[3],
        };
        store.reviews.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }

      throw new Error(`Unhandled SQL in catalog mock pool: ${s}`);
    }

    return { query, release() {} };
  }

  return {
    tenantAId,
    tenantBId,
    userAId,
    customerAId,
    query: (sql, params) => makeClient().query(sql, params),
    connect: async () => makeClient(),
    end: async () => {},
  };
}

test('Phase 3 tenant migration SQL includes all 6 catalog tables and approved product_type amendment', async () => {
  const sql = await readFile(join(MIGRATIONS_DIR, 'tenant', '0003_catalog.sql'), 'utf8');
  for (const tbl of [
    'categories',
    'products',
    'product_variants',
    'product_prices',
    'discounts',
    'reviews',
  ]) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${tbl}`), `Missing table ${tbl}`);
  }
  assert.ok(sql.includes("CHECK (product_type IN ('physical', 'digital'))"));
  assert.ok(sql.includes('uq_product_prices_variant_effective'));
});

test('Phase 3 Catalog — all 15 APIs (AX-034..AX-048), pricing, product_type & cache-aside', async () => {
  const pool = createCatalogMockPool();
  const cache = createMemoryCache();
  const config = loadConfig(buildTestEnv(), { loadDotenv: false });
  const container = buildContainer({ config, pool, cache, jobProducer: null });
  const srv = await startTestServer(createApp(container));

  const merchantJwt = await signAccessToken({
    sub: pool.userAId,
    email: 'merchant@acme.test',
    sid: randomUUID(),
    secret: config.JWT_ACCESS_SECRET,
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
    ttlSeconds: 600,
  });

  async function req(method, path, { token, tenantId, body } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (token) headers.authorization = `Bearer ${token}`;
    if (tenantId) headers['x-tenant-id'] = tenantId;
    const res = await fetch(`${srv.baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  }

  try {
    // Public catalog read rejects inactive/suspended tenant
    const suspendedRead = await req('GET', '/api/v1/products', { tenantId: pool.tenantBId });
    assert.equal(suspendedRead.status, 404);

    // AX-035 Create & AX-034 List & AX-036 Update categories
    const cat = await req('POST', '/api/v1/categories', {
      token: merchantJwt,
      tenantId: pool.tenantAId,
      body: { name: 'Apparel', slug: 'apparel' },
    });
    assert.equal(cat.status, 201);
    const catId = cat.body.data.id;

    // First public GET populates cache; second hits cache
    const cats1 = await req('GET', '/api/v1/categories', { tenantId: pool.tenantAId });
    assert.equal(cats1.status, 200);
    assert.equal(cats1.body.data.length, 1);

    const catUpd = await req('PATCH', `/api/v1/categories/${catId}`, {
      token: merchantJwt,
      tenantId: pool.tenantAId,
      body: { name: 'Apparel & Gear' },
    });
    assert.equal(catUpd.status, 200);

    // Cache version bumped -> fresh name visible immediately!
    const cats2 = await req('GET', '/api/v1/categories', { tenantId: pool.tenantAId });
    assert.equal(cats2.body.data[0].name, 'Apparel & Gear');

    // AX-038 Reject invalid product_type
    const badType = await req('POST', '/api/v1/products', {
      token: merchantJwt,
      tenantId: pool.tenantAId,
      body: { sku: 'BAD-1', name: 'Bad', product_type: 'service' },
    });
    assert.equal(badType.status, 400);

    // Create physical & digital products
    const physProd = await req('POST', '/api/v1/products', {
      token: merchantJwt,
      tenantId: pool.tenantAId,
      body: {
        category_id: catId,
        sku: 'TSHIRT-01',
        name: 'Classic T-Shirt',
        product_type: 'physical',
        description: 'Cotton tee',
      },
    });
    assert.equal(physProd.status, 201);
    const physId = physProd.body.data.id;

    const digProd = await req('POST', '/api/v1/products', {
      token: merchantJwt,
      tenantId: pool.tenantAId,
      body: { sku: 'EBOOK-01', name: 'Axiom Handbook PDF', product_type: 'digital' },
    });
    assert.equal(digProd.status, 201);
    const digId = digProd.body.data.id;

    // AX-037 List & filter by product_type
    const onlyDigital = await req('GET', '/api/v1/products?product_type=digital', {
      tenantId: pool.tenantAId,
    });
    assert.equal(onlyDigital.status, 200);
    assert.equal(onlyDigital.body.data.length, 1);
    assert.equal(onlyDigital.body.data[0].id, digId);

    // AX-040 Update product
    const updProd = await req('PATCH', `/api/v1/products/${physId}`, {
      token: merchantJwt,
      tenantId: pool.tenantAId,
      body: { name: 'Classic Cotton T-Shirt' },
    });
    assert.equal(updProd.status, 200);

    // AX-041 Add variant with exact decimal string price
    const badPrice = await req('POST', `/api/v1/products/${physId}/variants`, {
      token: merchantJwt,
      tenantId: pool.tenantAId,
      body: { sku: 'TSHIRT-BLK-M', price: 499.99, currency: 'INR' },
    });
    assert.equal(badPrice.status, 400);

    const varRes = await req('POST', `/api/v1/products/${physId}/variants`, {
      token: merchantJwt,
      tenantId: pool.tenantAId,
      body: {
        sku: 'TSHIRT-BLK-M',
        attributes: { size: 'M', color: 'black' },
        price: '499',
        currency: 'inr',
      },
    });
    assert.equal(varRes.status, 201);
    assert.equal(varRes.body.data.price, '499.00');
    assert.equal(varRes.body.data.currency, 'INR');
    const variantId = varRes.body.data.id;

    // AX-042 Update variant attributes
    const varUpd = await req('PATCH', `/api/v1/products/${physId}/variants/${variantId}`, {
      token: merchantJwt,
      tenantId: pool.tenantAId,
      body: { attributes: { size: 'M', color: 'obsidian' } },
    });
    assert.equal(varUpd.status, 200);

    // AX-043 Schedule future price — MUST NOT clobber current listed price 499.00!
    const futureTs = new Date(Date.now() + 86400 * 1000).toISOString();
    const sched = await req('POST', `/api/v1/products/${physId}/variants/${variantId}/prices`, {
      token: merchantJwt,
      tenantId: pool.tenantAId,
      body: { amount: '699.5', currency: 'INR', effective_from: futureTs },
    });
    assert.equal(sched.status, 201);
    assert.equal(sched.body.data.amount, '699.50');

    // Duplicate effective_from rejected with 409 PRICE_CONFLICT
    const schedConflict = await req(
      'POST',
      `/api/v1/products/${physId}/variants/${variantId}/prices`,
      {
        token: merchantJwt,
        tenantId: pool.tenantAId,
        body: { amount: '799.00', currency: 'INR', effective_from: futureTs },
      },
    );
    assert.equal(schedConflict.status, 409);
    assert.equal(schedConflict.body.error.code, 'PRICE_CONFLICT');

    // AX-039 Read product details -> effective current price is still 499.00, history has 2 rows
    const prodDetail = await req('GET', `/api/v1/products/${physId}`, {
      tenantId: pool.tenantAId,
    });
    assert.equal(prodDetail.status, 200);
    assert.equal(prodDetail.body.data.variants[0].price, '499.00');
    assert.equal(prodDetail.body.data.variants[0].price_history.length, 2);

    // Graceful degradation when Redis cache goes down
    cache.setFailMode(true);
    const degradedRead = await req('GET', `/api/v1/products/${physId}`, {
      tenantId: pool.tenantAId,
    });
    assert.equal(degradedRead.status, 200);
    cache.setFailMode(false);

    // AX-045 Submit & AX-044 List product reviews
    const rev = await req('POST', `/api/v1/products/${physId}/reviews`, {
      token: merchantJwt,
      tenantId: pool.tenantAId,
      body: { customer_id: pool.customerAId, rating: 5, comment: 'Great fabric' },
    });
    assert.equal(rev.status, 201);

    const dupRev = await req('POST', `/api/v1/products/${physId}/reviews`, {
      token: merchantJwt,
      tenantId: pool.tenantAId,
      body: { customer_id: pool.customerAId, rating: 4 },
    });
    assert.equal(dupRev.status, 409);

    const revList = await req('GET', `/api/v1/products/${physId}/reviews`, {
      tenantId: pool.tenantAId,
    });
    assert.equal(revList.status, 200);
    assert.equal(revList.body.data.length, 1);

    // AX-046 Create, AX-047 List, AX-048 Update discounts
    const badPct = await req('POST', '/api/v1/discounts', {
      token: merchantJwt,
      tenantId: pool.tenantAId,
      body: { code: 'TOO_HIGH', type: 'percentage', value: '120.00' },
    });
    assert.equal(badPct.status, 400);

    const disc = await req('POST', '/api/v1/discounts', {
      token: merchantJwt,
      tenantId: pool.tenantAId,
      body: {
        code: 'save10',
        type: 'percentage',
        value: '10.00',
        starts_at: '2026-12-01T00:00:00Z',
        ends_at: '2026-12-31T23:59:59Z',
      },
    });
    assert.equal(disc.status, 201);
    assert.equal(disc.body.data.code, 'SAVE10');
    const discId = disc.body.data.id;

    const discList = await req('GET', '/api/v1/discounts', {
      token: merchantJwt,
      tenantId: pool.tenantAId,
    });
    assert.equal(discList.status, 200);
    assert.equal(discList.body.data.length, 1);

    const discUpd = await req('PATCH', `/api/v1/discounts/${discId}`, {
      token: merchantJwt,
      tenantId: pool.tenantAId,
      body: { value: '15.00' },
    });
    assert.equal(discUpd.status, 200);
    assert.equal(discUpd.body.data.value, '15.00');
  } finally {
    await srv.close();
    await container.close();
  }
});
