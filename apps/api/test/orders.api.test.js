import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadConfig } from '@axiom/config';
import { fromMinorUnits, toMinorUnits } from '@axiom/contracts';
import { MIGRATIONS_DIR, deriveTenantSchemaName } from '@axiom/database';
import { signAccessToken } from '@axiom/security';
import { buildTestEnv, startTestServer } from '@axiom/testing';
import { buildContainer } from '../src/bootstrap/index.js';
import { createApp } from '../src/app.js';

function createOrdersMockPool() {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const schemaName = deriveTenantSchemaName('acme', tenantId);
  const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const customerId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const otherCustomerId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const addressId = 'eeee1111-1111-4111-8111-111111111111';

  const digitalProdId = randomUUID();
  const digitalVarId = 'f0000001-0000-4000-8000-000000000001';
  const physicalProdId = randomUUID();
  const physicalVarId = 'f0000002-0000-4000-8000-000000000002';
  const discountId = randomUUID();

  const store = {
    customers: new Map([
      [
        customerId,
        { id: customerId, email: 'buyer@acme.test', first_name: 'Buyer', status: 'active' },
      ],
      [
        otherCustomerId,
        { id: otherCustomerId, email: 'other@acme.test', first_name: 'Other', status: 'active' },
      ],
    ]),
    addresses: new Map([
      [
        addressId,
        {
          id: addressId,
          customer_id: customerId,
          line1: '1 Main St',
          city: 'Pune',
          state: 'MH',
          postal_code: '411001',
          country_code: 'IN',
        },
      ],
    ]),
    products: new Map([
      [
        digitalProdId,
        { id: digitalProdId, sku: 'EBOOK-1', product_type: 'digital', status: 'active' },
      ],
      [
        physicalProdId,
        { id: physicalProdId, sku: 'SHIRT-1', product_type: 'physical', status: 'active' },
      ],
    ]),
    variants: new Map([
      [
        digitalVarId,
        {
          id: digitalVarId,
          product_id: digitalProdId,
          sku: 'EBOOK-PDF',
          price: '500.00',
          currency: 'INR',
        },
      ],
      [
        physicalVarId,
        {
          id: physicalVarId,
          product_id: physicalProdId,
          sku: 'SHIRT-M',
          price: '1000.00',
          currency: 'INR',
        },
      ],
    ]),
    discounts: new Map([
      [
        discountId,
        {
          id: discountId,
          code: 'FLAT100',
          type: 'fixed',
          value: '100.00',
          starts_at: null,
          ends_at: null,
        },
      ],
    ]),
    carts: new Map(),
    cartItems: new Map(),
    orders: new Map(),
    orderItems: new Map(),
    shipments: new Map(),
    shipmentItems: new Map(),
    returns: new Map(),
    returnItems: new Map(),
  };

  function enrichVariant(v) {
    const p = store.products.get(v.product_id);
    return {
      ...v,
      listed_price: v.price,
      product_type: p.product_type,
      product_status: p.status,
      effective_amount: v.price,
      effective_currency: v.currency,
    };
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
        activeSchema = s.match(/SET LOCAL search_path TO "([^"]+)"/)?.[1] || null;
        return { rows: [], rowCount: 0 };
      }
      if (s.includes('FROM platform.tenants WHERE id = $1')) {
        return {
          rows:
            params[0] === tenantId
              ? [
                  {
                    id: tenantId,
                    slug: 'acme',
                    schema_name: schemaName,
                    business_name: 'Acme',
                    status: 'active',
                  },
                ]
              : [],
          rowCount: params[0] === tenantId ? 1 : 0,
        };
      }
      if (s.includes('FROM platform.memberships m LEFT JOIN platform.roles r')) {
        return {
          rows:
            params[0] === tenantId && params[1] === userId
              ? [
                  {
                    id: randomUUID(),
                    tenant_id: tenantId,
                    user_id: userId,
                    role_id: null,
                    status: 'active',
                  },
                ]
              : [],
          rowCount: 1,
        };
      }
      if (activeSchema !== schemaName) throw new Error(`Missing tenant search_path for SQL: ${s}`);

      // customers & addresses & discounts
      if (s.includes('FROM customers WHERE id = $1')) {
        const c = store.customers.get(params[0]);
        return { rows: c ? [c] : [], rowCount: c ? 1 : 0 };
      }
      if (s.includes('FROM customer_addresses WHERE id = $1 AND customer_id = $2')) {
        const a = store.addresses.get(params[0]);
        if (!a || a.customer_id !== params[1]) return { rows: [], rowCount: 0 };
        return { rows: [a], rowCount: 1 };
      }
      if (s.includes('FROM discounts WHERE upper(code) = upper($1)')) {
        const d = [...store.discounts.values()].find(
          (x) => x.code.toUpperCase() === String(params[0]).toUpperCase(),
        );
        return { rows: d ? [d] : [], rowCount: d ? 1 : 0 };
      }
      if (s.includes('FROM discounts WHERE id = $1')) {
        const d = store.discounts.get(params[0]);
        return { rows: d ? [d] : [], rowCount: d ? 1 : 0 };
      }

      // carts
      if (s.startsWith('INSERT INTO carts')) {
        const now = new Date().toISOString();
        const row = {
          id: randomUUID(),
          customer_id: params[0],
          status: 'active',
          created_at: now,
          last_activity_at: now,
          expires_at: params[1],
        };
        store.carts.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.includes('FROM carts WHERE id = $1')) {
        const row = store.carts.get(params[0]);
        return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
      }
      if (s.startsWith('UPDATE carts SET last_activity_at = now(), expires_at = $2')) {
        const row = store.carts.get(params[0]);
        row.last_activity_at = new Date().toISOString();
        row.expires_at = params[1];
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith("UPDATE carts SET status = 'checked_out'")) {
        const row = store.carts.get(params[0]);
        row.status = 'checked_out';
        row.last_activity_at = new Date().toISOString();
        return { rows: [{ ...row }], rowCount: 1 };
      }

      // variants & cart_items
      if (s.includes('FROM product_variants v JOIN products p ON p.id = v.product_id')) {
        const v = store.variants.get(params[0]);
        return { rows: v ? [enrichVariant(v)] : [], rowCount: v ? 1 : 0 };
      }
      if (s.includes('FROM cart_items ci JOIN product_variants v')) {
        const rows = [...store.cartItems.values()]
          .filter((ci) => ci.cart_id === params[0])
          .map((ci) => {
            const ev = enrichVariant(store.variants.get(ci.variant_id));
            return { ...ci, ...ev, id: ci.id };
          });
        return { rows, rowCount: rows.length };
      }
      if (s.includes('ON CONFLICT (cart_id, variant_id)')) {
        const [cart_id, variant_id, quantity, unit_price_snapshot] = params;
        const existing = [...store.cartItems.values()].find(
          (ci) => ci.cart_id === cart_id && ci.variant_id === variant_id,
        );
        if (existing) {
          existing.quantity += quantity;
          existing.unit_price_snapshot = unit_price_snapshot;
          return { rows: [{ ...existing }], rowCount: 1 };
        }
        const row = { id: randomUUID(), cart_id, variant_id, quantity, unit_price_snapshot };
        store.cartItems.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith('UPDATE cart_items SET quantity = $3')) {
        const ci = store.cartItems.get(params[0]);
        if (!ci || ci.cart_id !== params[1]) return { rows: [], rowCount: 0 };
        ci.quantity = params[2];
        return { rows: [{ ...ci }], rowCount: 1 };
      }
      if (s.startsWith('DELETE FROM cart_items WHERE id = $1 AND cart_id = $2')) {
        const ci = store.cartItems.get(params[0]);
        if (!ci || ci.cart_id !== params[1]) return { rows: [], rowCount: 0 };
        store.cartItems.delete(params[0]);
        return { rows: [{ id: ci.id }], rowCount: 1 };
      }

      // orders & order_items
      if (s.startsWith('INSERT INTO orders')) {
        const row = {
          id: randomUUID(),
          customer_id: params[0],
          shipping_address_id: params[1],
          discount_id: params[2],
          status: 'pending',
          currency: params[3],
          total_amount: params[4],
          placed_at: new Date().toISOString(),
        };
        store.orders.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith('INSERT INTO order_items')) {
        const row = {
          id: randomUUID(),
          order_id: params[0],
          variant_id: params[1],
          quantity: params[2],
          unit_price: params[3],
          tax_amount: params[4],
        };
        store.orderItems.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (
        s.startsWith('SELECT id, customer_id, shipping_address_id') &&
        s.includes('ORDER BY id ASC')
      ) {
        return { rows: [...store.orders.values()], rowCount: store.orders.size };
      }
      if (s.includes('FROM orders WHERE id = $1')) {
        const o = store.orders.get(params[0]);
        return { rows: o ? [{ ...o }] : [], rowCount: o ? 1 : 0 };
      }
      if (s.includes('FROM order_items WHERE order_id = ANY')) {
        const ids = new Set(params[0]);
        const rows = [...store.orderItems.values()].filter((oi) => ids.has(oi.order_id));
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith('UPDATE orders SET status = $2')) {
        const o = store.orders.get(params[0]);
        if (!o) return { rows: [], rowCount: 0 };
        o.status = params[1];
        return { rows: [{ ...o }], rowCount: 1 };
      }

      // shipments
      if (s.includes('FROM shipments WHERE order_id = $1')) {
        const rows = [...store.shipments.values()].filter((sh) => sh.order_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (s.includes('FROM shipments WHERE id = $1')) {
        const sh = store.shipments.get(params[0]);
        return { rows: sh ? [{ ...sh }] : [], rowCount: sh ? 1 : 0 };
      }
      if (s.includes('FROM shipment_items WHERE shipment_id = ANY')) {
        const ids = new Set(params[0]);
        const rows = [...store.shipmentItems.values()].filter((si) => ids.has(si.shipment_id));
        return { rows, rowCount: rows.length };
      }
      if (s.includes('SUM(si.quantity)')) {
        const ids = new Set(params[0]);
        const sums = new Map();
        for (const si of store.shipmentItems.values()) {
          const sh = store.shipments.get(si.shipment_id);
          if (ids.has(si.order_item_id) && sh?.status !== 'cancelled') {
            sums.set(si.order_item_id, (sums.get(si.order_item_id) || 0) + si.quantity);
          }
        }
        return {
          rows: [...sums.entries()].map(([order_item_id, shipped_qty]) => ({
            order_item_id,
            shipped_qty,
          })),
          rowCount: sums.size,
        };
      }
      if (s.startsWith('INSERT INTO shipments')) {
        const row = {
          id: randomUUID(),
          order_id: params[0],
          carrier: params[1],
          tracking_number: params[2],
          status: 'pending',
        };
        store.shipments.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith('INSERT INTO shipment_items')) {
        const row = {
          id: randomUUID(),
          shipment_id: params[0],
          order_item_id: params[1],
          quantity: params[2],
        };
        store.shipmentItems.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith('UPDATE shipments SET')) {
        const sh = store.shipments.get(params[0]);
        if (!sh) return { rows: [], rowCount: 0 };
        const mStatus = s.match(/status = \$(\d+)/);
        const mTrack = s.match(/tracking_number = \$(\d+)/);
        if (mStatus) sh.status = params[Number(mStatus[1]) - 1];
        if (mTrack) sh.tracking_number = params[Number(mTrack[1]) - 1];
        return { rows: [{ ...sh }], rowCount: 1 };
      }

      // returns
      if (s.includes('FROM returns WHERE id = $1')) {
        const r = store.returns.get(params[0]);
        return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 };
      }
      if (s.includes('FROM return_items WHERE return_id = $1')) {
        const rows = [...store.returnItems.values()].filter((ri) => ri.return_id === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (s.includes('SUM(ri.quantity)')) {
        const ids = new Set(params[0]);
        const sums = new Map();
        for (const ri of store.returnItems.values()) {
          const r = store.returns.get(ri.return_id);
          if (ids.has(ri.order_item_id) && !['rejected', 'cancelled'].includes(r?.status)) {
            sums.set(ri.order_item_id, (sums.get(ri.order_item_id) || 0) + ri.quantity);
          }
        }
        return {
          rows: [...sums.entries()].map(([order_item_id, returned_qty]) => ({
            order_item_id,
            returned_qty,
          })),
          rowCount: sums.size,
        };
      }
      if (s.startsWith('INSERT INTO returns')) {
        const row = {
          id: randomUUID(),
          order_id: params[0],
          customer_id: params[1],
          status: 'requested',
          reason: params[2],
        };
        store.returns.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith('INSERT INTO return_items')) {
        const row = {
          id: randomUUID(),
          return_id: params[0],
          order_item_id: params[1],
          quantity: params[2],
        };
        store.returnItems.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith('UPDATE returns SET status = $2')) {
        const r = store.returns.get(params[0]);
        if (!r) return { rows: [], rowCount: 0 };
        r.status = params[1];
        return { rows: [{ ...r }], rowCount: 1 };
      }

      throw new Error(`Unhandled SQL in orders mock pool: ${s}`);
    }
    return { query, release() {} };
  }

  return {
    tenantId,
    userId,
    customerId,
    otherCustomerId,
    addressId,
    digitalVarId,
    physicalVarId,
    store,
    query: (sql, params) => makeClient().query(sql, params),
    connect: async () => makeClient(),
    end: async () => {},
  };
}

test('Exact BigInt minor-unit money conversion has zero floating-point drift', () => {
  assert.equal(fromMinorUnits(toMinorUnits('0.10') + toMinorUnits('0.20')), '0.30');
  assert.equal(fromMinorUnits(toMinorUnits('499.99') * 3n), '1499.97');
});

test('Phase 4 tenant migration SQL contains all 8 orders tables and approved amendments', async () => {
  const sql = await readFile(join(MIGRATIONS_DIR, 'tenant', '0004_orders.sql'), 'utf8');
  for (const tbl of [
    'carts',
    'cart_items',
    'orders',
    'order_items',
    'shipments',
    'shipment_items',
    'returns',
    'return_items',
  ]) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${tbl}`), `Missing ${tbl}`);
  }
  assert.ok(sql.includes('created_at TIMESTAMPTZ NOT NULL'));
  assert.ok(sql.includes('last_activity_at TIMESTAMPTZ NOT NULL'));
  assert.ok(sql.includes('chk_shipments_carrier_nonblank'));
  assert.ok(sql.includes('chk_returns_reason_nonblank'));
});

test('Phase 4 Orders — all 15 APIs (AX-049..AX-063), digital/physical rules & inventory boundary', async () => {
  const pool = createOrdersMockPool();
  const config = loadConfig(buildTestEnv(), { loadDotenv: false });
  const container = buildContainer({
    config,
    pool,
    cache: null,
    jobProducer: null,
    // Explicitly test the unavailable-inventory boundary inside the isolated Phase 4 unit test
    inventoryPort: {
      isAvailable: false,
      async reserveForOrderItems() {},
      async releaseForOrder() {},
    },
  });
  const srv = await startTestServer(createApp(container));

  const token = await signAccessToken({
    sub: pool.userId,
    email: 'merchant@acme.test',
    sid: randomUUID(),
    secret: config.JWT_ACCESS_SECRET,
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
    ttlSeconds: 600,
  });

  async function req(method, path, body) {
    const res = await fetch(`${srv.baseUrl}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        'x-tenant-id': pool.tenantId,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  try {
    // Reject client overriding server-maintained cart timestamps
    assert.equal(
      (await req('POST', '/api/v1/carts', { created_at: '2020-01-01T00:00:00Z' })).status,
      400,
    );

    // AX-049..AX-053 Digital cart workflow (no shipping address, no inventory reservation)
    const digCart = await req('POST', '/api/v1/carts', { customer_id: pool.customerId });
    assert.equal(digCart.status, 201);
    assert.ok(digCart.body.data.created_at);
    assert.ok(digCart.body.data.last_activity_at);
    assert.ok(digCart.body.data.expires_at);
    const digCartId = digCart.body.data.id;

    const addDig = await req('POST', `/api/v1/carts/${digCartId}/items`, {
      variant_id: pool.digitalVarId,
      quantity: 2,
    });
    assert.equal(addDig.status, 201);
    const digItemId = addDig.body.data.id;

    const updDig = await req('PATCH', `/api/v1/carts/${digCartId}/items/${digItemId}`, {
      quantity: 3,
    });
    assert.equal(updDig.status, 200);
    assert.equal(updDig.body.data.quantity, 3);

    // Add & remove a second item
    const addTmp = await req('POST', `/api/v1/carts/${digCartId}/items`, {
      variant_id: pool.physicalVarId,
      quantity: 1,
    });
    assert.equal(addTmp.status, 201);
    const delTmp = await req('DELETE', `/api/v1/carts/${digCartId}/items/${addTmp.body.data.id}`);
    assert.equal(delTmp.status, 204);

    // AX-050 Read cart
    const readCart = await req('GET', `/api/v1/carts/${digCartId}`);
    assert.equal(readCart.status, 200);
    assert.equal(readCart.body.data.items.length, 1);

    // Tamper snapshot in memory -> checkout MUST use authoritative DB price (500.00 * 3 - 100.00 = 1400.00)!
    pool.store.cartItems.get(digItemId).unit_price_snapshot = '1.00';

    // AX-054 Digital-only checkout succeeds WITHOUT shipping address or inventory adapter
    const digCheckout = await req('POST', `/api/v1/carts/${digCartId}/checkout`, {
      customer_id: pool.customerId,
      discount_code: 'FLAT100',
    });
    assert.equal(digCheckout.status, 201);
    assert.equal(digCheckout.body.data.total_amount, '1400.00');
    assert.equal(digCheckout.body.data.shipping_address_id, null);
    const orderId = digCheckout.body.data.id;
    const orderItemId = digCheckout.body.data.items[0].id;

    // Physical cart without shipping address -> 422 SHIPPING_ADDRESS_REQUIRED
    const physCart = await req('POST', '/api/v1/carts', { customer_id: pool.customerId });
    await req('POST', `/api/v1/carts/${physCart.body.data.id}/items`, {
      variant_id: pool.physicalVarId,
      quantity: 1,
    });
    const noAddr = await req('POST', `/api/v1/carts/${physCart.body.data.id}/checkout`, {
      customer_id: pool.customerId,
    });
    assert.equal(noAddr.status, 422);
    assert.equal(noAddr.body.error.code, 'SHIPPING_ADDRESS_REQUIRED');

    // Physical cart WITH shipping address -> explicitly 503 INVENTORY_RESERVATION_UNAVAILABLE (Phase 5 boundary!)
    const blockedPhys = await req('POST', `/api/v1/carts/${physCart.body.data.id}/checkout`, {
      customer_id: pool.customerId,
      shipping_address_id: pool.addressId,
    });
    assert.equal(blockedPhys.status, 503);
    assert.equal(blockedPhys.body.error.code, 'INVENTORY_RESERVATION_UNAVAILABLE');

    // AX-055 List & AX-056 Get orders
    assert.equal((await req('GET', '/api/v1/orders')).body.data.length, 1);
    assert.equal((await req('GET', `/api/v1/orders/${orderId}`)).status, 200);

    // AX-058 Shipment requires nonblank carrier; tracking_number optional; cannot overship
    const noCarrier = await req('POST', `/api/v1/orders/${orderId}/shipments`, {
      carrier: '   ',
      items: [{ order_item_id: orderItemId, quantity: 1 }],
    });
    assert.equal(noCarrier.status, 400);

    const overShip = await req('POST', `/api/v1/orders/${orderId}/shipments`, {
      carrier: 'Blue Dart',
      items: [{ order_item_id: orderItemId, quantity: 4 }],
    });
    assert.equal(overShip.status, 422);

    const ship = await req('POST', `/api/v1/orders/${orderId}/shipments`, {
      carrier: 'Blue Dart',
      items: [{ order_item_id: orderItemId, quantity: 2 }],
    });
    assert.equal(ship.status, 201);
    assert.equal(ship.body.data.tracking_number, null);
    const shipId = ship.body.data.id;

    // AX-059 Update shipment tracking & legal transition enforcement
    const badTrans = await req('PATCH', `/api/v1/shipments/${shipId}`, { status: 'delivered' });
    assert.equal(badTrans.status, 409);

    const updShip = await req('PATCH', `/api/v1/shipments/${shipId}`, {
      status: 'in_transit',
      tracking_number: 'BD123456',
    });
    assert.equal(updShip.status, 200);
    assert.equal(updShip.body.data.tracking_number, 'BD123456');

    // AX-060 List shipments
    assert.equal((await req('GET', `/api/v1/orders/${orderId}/shipments`)).body.data.length, 1);

    // AX-061 Return requires reason, ownership & quantity guards
    const noReason = await req('POST', `/api/v1/orders/${orderId}/returns`, {
      customer_id: pool.customerId,
      reason: '   ',
      items: [{ order_item_id: orderItemId, quantity: 1 }],
    });
    assert.equal(noReason.status, 400);

    const wrongCust = await req('POST', `/api/v1/orders/${orderId}/returns`, {
      customer_id: pool.otherCustomerId,
      reason: 'damaged item',
      items: [{ order_item_id: orderItemId, quantity: 1 }],
    });
    assert.equal(wrongCust.status, 403);

    const overRet = await req('POST', `/api/v1/orders/${orderId}/returns`, {
      customer_id: pool.customerId,
      reason: 'damaged item',
      items: [{ order_item_id: orderItemId, quantity: 5 }],
    });
    assert.equal(overRet.status, 422);

    const ret = await req('POST', `/api/v1/orders/${orderId}/returns`, {
      customer_id: pool.customerId,
      reason: 'damaged item',
      items: [{ order_item_id: orderItemId, quantity: 1 }],
    });
    assert.equal(ret.status, 201);
    const retId = ret.body.data.id;

    // AX-062 Get & AX-063 Decide return (single decision)
    assert.equal((await req('GET', `/api/v1/returns/${retId}`)).status, 200);
    const decide = await req('POST', `/api/v1/returns/${retId}/decision`, { decision: 'approved' });
    assert.equal(decide.status, 201);
    assert.equal(decide.body.data.status, 'approved');
    assert.equal(
      (await req('POST', `/api/v1/returns/${retId}/decision`, { decision: 'rejected' })).status,
      409,
    );

    // AX-057 Cancel order (allowed once from pending, rejected second time)
    const cancel = await req('POST', `/api/v1/orders/${orderId}/cancel`);
    assert.equal(cancel.status, 200);
    assert.equal(cancel.body.data.status, 'cancelled');
    assert.equal((await req('POST', `/api/v1/orders/${orderId}/cancel`)).status, 409);
  } finally {
    await srv.close();
    await container.close();
  }
});
