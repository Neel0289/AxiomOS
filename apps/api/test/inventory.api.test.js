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

function createInventoryAndCheckoutMockPool() {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const schemaName = deriveTenantSchemaName('acme', tenantId);
  const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const membershipId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const customerId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const addressId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const productId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  const variantId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

  const store = {
    customers: new Map([
      [customerId, { id: customerId, email: 'b@acme.test', first_name: 'B', status: 'active' }],
    ]),
    addresses: new Map([
      [
        addressId,
        {
          id: addressId,
          customer_id: customerId,
          line1: '1 Main',
          city: 'Pune',
          country_code: 'IN',
        },
      ],
    ]),
    products: new Map([
      [productId, { id: productId, sku: 'SHOE-1', product_type: 'physical', status: 'active' }],
    ]),
    variants: new Map([
      [
        variantId,
        { id: variantId, product_id: productId, sku: 'SHOE-42', price: '2500.00', currency: 'INR' },
      ],
    ]),
    warehouses: new Map(),
    inventoryItems: new Map(),
    reservations: new Map(),
    movements: [],
    adjustments: new Map(),
    suppliers: new Map(),
    purchaseOrders: new Map(),
    poItems: new Map(),
    goodsReceipts: new Map(),
    grItems: new Map(),
    carts: new Map(),
    cartItems: new Map(),
    orders: new Map(),
    orderItems: new Map(),
  };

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
          rowCount: 1,
        };
      }
      if (s.includes('FROM platform.memberships m LEFT JOIN platform.roles r')) {
        return {
          rows:
            params[0] === tenantId && params[1] === userId
              ? [
                  {
                    id: membershipId,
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

      // warehouses
      if (s.includes('FROM warehouses ORDER BY')) {
        return { rows: [...store.warehouses.values()], rowCount: store.warehouses.size };
      }
      if (s.includes('FROM warehouses WHERE upper(code) = upper($1)')) {
        const w = [...store.warehouses.values()].find(
          (x) => x.code.toUpperCase() === String(params[0]).toUpperCase(),
        );
        return { rows: w ? [w] : [], rowCount: w ? 1 : 0 };
      }
      if (s.includes('FROM warehouses WHERE id = $1')) {
        const w = store.warehouses.get(params[0]);
        return { rows: w ? [w] : [], rowCount: w ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO warehouses')) {
        const row = { id: randomUUID(), name: params[0], code: params[1], address: params[2] };
        store.warehouses.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.startsWith('UPDATE warehouses SET')) {
        const w = store.warehouses.get(params[0]);
        if (!w) return { rows: [], rowCount: 0 };
        const mAddr = s.match(/address = \$(\d+)/);
        const mName = s.match(/name = \$(\d+)/);
        if (mAddr) w.address = params[Number(mAddr[1]) - 1];
        if (mName) w.name = params[Number(mName[1]) - 1];
        return { rows: [w], rowCount: 1 };
      }

      // suppliers
      if (s.includes('FROM suppliers ORDER BY')) {
        return { rows: [...store.suppliers.values()], rowCount: store.suppliers.size };
      }
      if (s.includes('FROM suppliers WHERE id = $1')) {
        const sup = store.suppliers.get(params[0]);
        return { rows: sup ? [sup] : [], rowCount: sup ? 1 : 0 };
      }
      if (s.startsWith('INSERT INTO suppliers')) {
        const row = { id: randomUUID(), name: params[0], email: params[1], status: params[2] };
        store.suppliers.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.startsWith('UPDATE suppliers SET')) {
        const sup = store.suppliers.get(params[0]);
        if (!sup) return { rows: [], rowCount: 0 };
        const mName = s.match(/name = \$(\d+)/);
        if (mName) sup.name = params[Number(mName[1]) - 1];
        return { rows: [sup], rowCount: 1 };
      }

      // purchase_orders & items
      if (s.startsWith('INSERT INTO purchase_orders')) {
        const row = {
          id: randomUUID(),
          supplier_id: params[0],
          warehouse_id: params[1],
          status: 'draft',
          ordered_at: null,
        };
        store.purchaseOrders.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith('INSERT INTO purchase_order_items')) {
        const row = {
          id: randomUUID(),
          purchase_order_id: params[0],
          variant_id: params[1],
          quantity: params[2],
          unit_cost: params[3],
        };
        store.poItems.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (
        s.startsWith(
          'SELECT id, supplier_id, warehouse_id, status, ordered_at FROM purchase_orders',
        ) &&
        s.includes('ORDER BY')
      ) {
        return { rows: [...store.purchaseOrders.values()], rowCount: store.purchaseOrders.size };
      }
      if (s.includes('FROM purchase_orders WHERE id = $1')) {
        const po = store.purchaseOrders.get(params[0]);
        return { rows: po ? [{ ...po }] : [], rowCount: po ? 1 : 0 };
      }
      if (s.includes('FROM purchase_order_items WHERE purchase_order_id = ANY')) {
        const ids = new Set(params[0]);
        const rows = [...store.poItems.values()].filter((i) => ids.has(i.purchase_order_id));
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith("UPDATE purchase_orders SET status = 'submitted'")) {
        const po = store.purchaseOrders.get(params[0]);
        if (!po || po.status !== 'draft') return { rows: [], rowCount: 0 };
        po.status = 'submitted';
        po.ordered_at = new Date().toISOString();
        return { rows: [{ ...po }], rowCount: 1 };
      }
      if (s.startsWith('UPDATE purchase_orders SET status = $2')) {
        const po = store.purchaseOrders.get(params[0]);
        po.status = params[1];
        return { rows: [{ ...po }], rowCount: 1 };
      }

      // goods_receipts & items
      if (s.includes('SUM(quantity_received)')) {
        const ids = new Set(params[0]);
        const sums = new Map();
        for (const gi of store.grItems.values()) {
          if (ids.has(gi.purchase_order_item_id)) {
            sums.set(
              gi.purchase_order_item_id,
              (sums.get(gi.purchase_order_item_id) || 0) + gi.quantity_received,
            );
          }
        }
        return {
          rows: [...sums.entries()].map(([purchase_order_item_id, received_qty]) => ({
            purchase_order_item_id,
            received_qty,
          })),
          rowCount: sums.size,
        };
      }
      if (s.startsWith('INSERT INTO goods_receipts')) {
        const row = {
          id: randomUUID(),
          purchase_order_id: params[0],
          warehouse_id: params[1],
          received_at: new Date().toISOString(),
        };
        store.goodsReceipts.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith('INSERT INTO goods_receipt_items')) {
        const row = {
          id: randomUUID(),
          goods_receipt_id: params[0],
          purchase_order_item_id: params[1],
          quantity_received: params[2],
        };
        store.grItems.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }

      // inventory_items
      if (s.includes('ON CONFLICT (warehouse_id, variant_id)')) {
        const [warehouse_id, variant_id, qtyAdded] = params;
        const existing = [...store.inventoryItems.values()].find(
          (i) => i.warehouse_id === warehouse_id && i.variant_id === variant_id,
        );
        if (existing) {
          existing.on_hand += qtyAdded;
          existing.version += 1;
          return { rows: [{ ...existing }], rowCount: 1 };
        }
        const row = {
          id: randomUUID(),
          warehouse_id,
          variant_id,
          on_hand: qtyAdded,
          reserved: 0,
          version: 1,
        };
        store.inventoryItems.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.includes('FROM inventory_items ii JOIN warehouses w')) {
        const rows = [...store.inventoryItems.values()].map((i) => ({
          ...i,
          warehouse_code: store.warehouses.get(i.warehouse_id)?.code,
          variant_sku: store.variants.get(i.variant_id)?.sku,
        }));
        return { rows, rowCount: rows.length };
      }
      if (s.includes('FROM inventory_items WHERE id = $1')) {
        const i = store.inventoryItems.get(params[0]);
        return { rows: i ? [{ ...i }] : [], rowCount: i ? 1 : 0 };
      }
      if (s.includes('FROM inventory_items WHERE variant_id = $1 AND (on_hand - reserved) > 0')) {
        const rows = [...store.inventoryItems.values()]
          .filter((i) => i.variant_id === params[0] && i.on_hand - i.reserved > 0)
          .sort((a, b) => a.id.localeCompare(b.id));
        return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
      }
      if (s.startsWith('UPDATE inventory_items SET on_hand = on_hand + $2')) {
        const [id, delta, expectedVersion] = params;
        const i = store.inventoryItems.get(id);
        if (
          !i ||
          i.version !== expectedVersion ||
          i.on_hand + delta < i.reserved ||
          i.on_hand + delta < 0
        ) {
          return { rows: [], rowCount: 0 };
        }
        i.on_hand += delta;
        i.version += 1;
        return { rows: [{ ...i }], rowCount: 1 };
      }
      if (s.startsWith('UPDATE inventory_items SET reserved = reserved + $2')) {
        const [id, qty, expectedVersion] = params;
        const i = store.inventoryItems.get(id);
        if (!i || i.version !== expectedVersion || i.on_hand - i.reserved < qty) {
          return { rows: [], rowCount: 0 };
        }
        i.reserved += qty;
        i.version += 1;
        return { rows: [{ ...i }], rowCount: 1 };
      }
      if (s.startsWith('UPDATE inventory_items SET reserved = GREATEST(0, reserved - $2)')) {
        const i = store.inventoryItems.get(params[0]);
        if (!i) return { rows: [], rowCount: 0 };
        i.reserved = Math.max(0, i.reserved - params[1]);
        i.version += 1;
        return { rows: [{ ...i }], rowCount: 1 };
      }

      // stock_movements
      if (s.startsWith('INSERT INTO stock_movements')) {
        const row = {
          id: randomUUID(),
          inventory_item_id: params[0],
          order_item_id: params[1],
          purchase_order_item_id: params[2],
          quantity_delta: params[3],
          reason: params[4],
          occurred_at: new Date().toISOString(),
        };
        store.movements.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.includes('FROM stock_movements WHERE inventory_item_id = $1')) {
        const rows = store.movements.filter((m) => m.inventory_item_id === params[0]);
        return { rows, rowCount: rows.length };
      }

      // stock_adjustments
      if (s.startsWith('INSERT INTO stock_adjustments')) {
        const row = {
          id: randomUUID(),
          inventory_item_id: params[0],
          quantity_delta: params[1],
          reason: params[2],
          approved_by: null,
        };
        store.adjustments.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.includes('FROM stock_adjustments WHERE id = $1')) {
        const a = store.adjustments.get(params[0]);
        return { rows: a ? [{ ...a }] : [], rowCount: a ? 1 : 0 };
      }
      if (s.startsWith('UPDATE stock_adjustments SET approved_by = $2')) {
        const a = store.adjustments.get(params[0]);
        if (!a || a.approved_by !== null) return { rows: [], rowCount: 0 };
        a.approved_by = params[1];
        return { rows: [{ ...a }], rowCount: 1 };
      }

      // stock_reservations
      if (s.includes('FROM stock_reservations WHERE inventory_item_id = $1')) {
        const rows = [...store.reservations.values()].filter(
          (r) => r.inventory_item_id === params[0],
        );
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith('INSERT INTO stock_reservations')) {
        const row = {
          id: randomUUID(),
          inventory_item_id: params[0],
          order_item_id: params[1],
          quantity: params[2],
          status: 'active',
          expires_at: params[3],
        };
        store.reservations.set(row.id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.includes('FROM stock_reservations sr JOIN order_items oi')) {
        const rows = [...store.reservations.values()].filter((r) => {
          const oi = store.orderItems.get(r.order_item_id);
          return oi?.order_id === params[0] && r.status === 'active';
        });
        return { rows: rows.map((r) => ({ ...r })), rowCount: rows.length };
      }
      if (s.startsWith('UPDATE stock_reservations SET status = $2')) {
        const r = store.reservations.get(params[0]);
        if (r) r.status = params[1];
        return { rows: [], rowCount: r ? 1 : 0 };
      }

      // cross-module checkout/cancel queries
      if (s.includes('FROM customers WHERE id = $1')) {
        const c = store.customers.get(params[0]);
        return { rows: c ? [c] : [], rowCount: c ? 1 : 0 };
      }
      if (s.includes('FROM customer_addresses WHERE id = $1 AND customer_id = $2')) {
        const a = store.addresses.get(params[0]);
        return { rows: a && a.customer_id === params[1] ? [a] : [], rowCount: 1 };
      }
      if (s.includes('FROM product_variants v JOIN products p ON p.id = v.product_id')) {
        const v = store.variants.get(params[0]);
        const p = store.products.get(v.product_id);
        return {
          rows: [
            {
              ...v,
              listed_price: v.price,
              product_type: p.product_type,
              product_status: p.status,
              effective_amount: v.price,
              effective_currency: v.currency,
            },
          ],
          rowCount: 1,
        };
      }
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
        const c = store.carts.get(params[0]);
        return { rows: c ? [{ ...c }] : [], rowCount: c ? 1 : 0 };
      }
      if (s.includes('ON CONFLICT (cart_id, variant_id)')) {
        const row = {
          id: randomUUID(),
          cart_id: params[0],
          variant_id: params[1],
          quantity: params[2],
          unit_price_snapshot: params[3],
        };
        store.cartItems.set(row.id, row);
        return { rows: [{ ...row }], rowCount: 1 };
      }
      if (s.startsWith('UPDATE carts SET last_activity_at')) {
        return { rows: [store.carts.get(params[0])], rowCount: 1 };
      }
      if (s.startsWith("UPDATE carts SET status = 'checked_out'")) {
        const c = store.carts.get(params[0]);
        c.status = 'checked_out';
        return { rows: [{ ...c }], rowCount: 1 };
      }
      if (s.includes('FROM cart_items ci JOIN product_variants v')) {
        const rows = [...store.cartItems.values()]
          .filter((ci) => ci.cart_id === params[0])
          .map((ci) => {
            const v = store.variants.get(ci.variant_id);
            const p = store.products.get(v.product_id);
            return {
              ...ci,
              ...v,
              id: ci.id,
              listed_price: v.price,
              product_type: p.product_type,
              product_status: p.status,
              effective_amount: v.price,
              effective_currency: v.currency,
            };
          });
        return { rows, rowCount: rows.length };
      }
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
      if (s.includes('FROM orders WHERE id = $1')) {
        const o = store.orders.get(params[0]);
        return { rows: o ? [{ ...o }] : [], rowCount: o ? 1 : 0 };
      }
      if (s.startsWith('UPDATE orders SET status = $2')) {
        const o = store.orders.get(params[0]);
        o.status = params[1];
        return { rows: [{ ...o }], rowCount: 1 };
      }
      if (s.includes('FROM order_items WHERE order_id = ANY')) {
        const ids = new Set(params[0]);
        return {
          rows: [...store.orderItems.values()].filter((oi) => ids.has(oi.order_id)),
          rowCount: 1,
        };
      }

      throw new Error(`Unhandled SQL in inventory mock pool: ${s}`);
    }
    return { query, release() {} };
  }

  return {
    tenantId,
    userId,
    customerId,
    addressId,
    variantId,
    store,
    query: (sql, params) => makeClient().query(sql, params),
    connect: async () => makeClient(),
    end: async () => {},
  };
}

test('Phase 5 tenant migration SQL contains all 10 inventory tables and approved warehouse amendment', async () => {
  const sql = await readFile(join(MIGRATIONS_DIR, 'tenant', '0005_inventory.sql'), 'utf8');
  for (const tbl of [
    'warehouses',
    'inventory_items',
    'stock_reservations',
    'stock_movements',
    'suppliers',
    'purchase_orders',
    'purchase_order_items',
    'goods_receipts',
    'goods_receipt_items',
    'stock_adjustments',
  ]) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${tbl}`), `Missing ${tbl}`);
  }
  assert.ok(sql.includes('chk_warehouses_address_nonblank'));
  assert.ok(sql.includes('chk_inventory_items_reserved_le_on_hand'));
  assert.ok(sql.includes('uq_inventory_items_warehouse_variant'));
});

test('Phase 5 Inventory — all 16 APIs (AX-064..AX-079) + cross-module physical checkout & oversell guard', async () => {
  const pool = createInventoryAndCheckoutMockPool();
  const config = loadConfig(buildTestEnv(), { loadDotenv: false });
  const container = buildContainer({ config, pool, cache: null, jobProducer: null });
  const srv = await startTestServer(createApp(container));

  const token = await signAccessToken({
    sub: pool.userId,
    email: 'ops@acme.test',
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
    return { status: res.status, body: await res.json() };
  }

  try {
    // AX-065 Warehouse requires nonblank address
    assert.equal(
      (await req('POST', '/api/v1/warehouses', { name: 'Main', code: 'WH1', address: '   ' }))
        .status,
      400,
    );
    const wh = await req('POST', '/api/v1/warehouses', {
      name: 'Ahmedabad Hub',
      code: 'amd-01',
      address: 'Plot 12 GIDC, Ahmedabad',
    });
    assert.equal(wh.status, 201);
    assert.equal(wh.body.data.code, 'AMD-01');
    const whId = wh.body.data.id;

    // AX-064 List & AX-066 Update warehouse
    assert.equal((await req('GET', '/api/v1/warehouses')).body.data.length, 1);
    assert.equal(
      (await req('PATCH', `/api/v1/warehouses/${whId}`, { name: 'Ahmedabad Central' })).status,
      200,
    );

    // AX-072..AX-074 Suppliers
    const sup = await req('POST', '/api/v1/suppliers', {
      name: 'Apex Textiles',
      email: 'sales@apex.test',
    });
    assert.equal(sup.status, 201);
    const supId = sup.body.data.id;
    assert.equal((await req('GET', '/api/v1/suppliers')).body.data.length, 1);
    assert.equal(
      (await req('PATCH', `/api/v1/suppliers/${supId}`, { name: 'Apex Ltd' })).status,
      200,
    );

    // AX-075..AX-078 Purchase Orders
    const po = await req('POST', '/api/v1/purchase-orders', {
      supplier_id: supId,
      warehouse_id: whId,
      items: [{ variant_id: pool.variantId, quantity: 10, unit_cost: '1200.00' }],
    });
    assert.equal(po.status, 201);
    const poId = po.body.data.id;
    const poItemId = po.body.data.items[0].id;
    assert.equal((await req('GET', '/api/v1/purchase-orders')).body.data.length, 1);
    assert.equal((await req('GET', `/api/v1/purchase-orders/${poId}`)).status, 200);

    // Cannot receive draft PO
    assert.equal(
      (
        await req('POST', `/api/v1/purchase-orders/${poId}/goods-receipts`, {
          items: [{ purchase_order_item_id: poItemId, quantity_received: 5 }],
        })
      ).status,
      409,
    );

    assert.equal((await req('POST', `/api/v1/purchase-orders/${poId}/submit`)).status, 200);

    // AX-079 Partial receive (6) + over-receive guard (5 > 4 remaining) + final receive (4)
    const gr1 = await req('POST', `/api/v1/purchase-orders/${poId}/goods-receipts`, {
      items: [{ purchase_order_item_id: poItemId, quantity_received: 6 }],
    });
    assert.equal(gr1.status, 201);
    assert.equal(
      (await req('GET', `/api/v1/purchase-orders/${poId}`)).body.data.status,
      'partially_received',
    );

    const overGr = await req('POST', `/api/v1/purchase-orders/${poId}/goods-receipts`, {
      items: [{ purchase_order_item_id: poItemId, quantity_received: 5 }],
    });
    assert.equal(overGr.status, 422);

    const gr2 = await req('POST', `/api/v1/purchase-orders/${poId}/goods-receipts`, {
      items: [{ purchase_order_item_id: poItemId, quantity_received: 4 }],
    });
    assert.equal(gr2.status, 201);
    assert.equal(
      (await req('GET', `/api/v1/purchase-orders/${poId}`)).body.data.status,
      'received',
    );

    // AX-067 Read inventory (10 on_hand, 0 reserved, version 2)
    const invList = await req('GET', '/api/v1/inventory');
    assert.equal(invList.status, 200);
    const invItem = invList.body.data[0];
    assert.equal(invItem.on_hand, 10);
    assert.equal(invItem.available, 10);
    assert.equal(invItem.version, 2);

    // AX-068 Movements (2 goods_receipt movements)
    assert.equal(
      (await req('GET', `/api/v1/inventory/${invItem.id}/movements`)).body.data.length,
      2,
    );

    // AX-069 Request & AX-070 Approve adjustment (with optimistic version check & no double approve)
    const adj = await req('POST', `/api/v1/inventory/${invItem.id}/adjustments`, {
      quantity_delta: -2,
      reason: 'damaged in transit',
    });
    assert.equal(adj.status, 201);
    const adjId = adj.body.data.id;

    const badVer = await req('POST', `/api/v1/inventory/adjustments/${adjId}/approve`, {
      expected_version: 99,
    });
    assert.equal(badVer.status, 409);
    assert.equal(badVer.body.error.code, 'VERSION_CONFLICT');

    const okAdj = await req('POST', `/api/v1/inventory/adjustments/${adjId}/approve`, {
      expected_version: 2,
    });
    assert.equal(okAdj.status, 200);
    assert.equal(okAdj.body.data.inventory_item.on_hand, 8);
    assert.equal(okAdj.body.data.inventory_item.version, 3);

    // Duplicate approval rejected
    assert.equal(
      (await req('POST', `/api/v1/inventory/adjustments/${adjId}/approve`, {})).status,
      409,
    );

    // Cross-module: PHYSICAL checkout (AX-054) NOW SUCCEEDS via real inventoryPort!
    const cart1 = await req('POST', '/api/v1/carts', { customer_id: pool.customerId });
    await req('POST', `/api/v1/carts/${cart1.body.data.id}/items`, {
      variant_id: pool.variantId,
      quantity: 5,
    });
    const order1 = await req('POST', `/api/v1/carts/${cart1.body.data.id}/checkout`, {
      customer_id: pool.customerId,
      shipping_address_id: pool.addressId,
    });
    assert.equal(order1.status, 201);

    // Verify 5 reserved, 3 available
    const afterRes = (await req('GET', '/api/v1/inventory')).body.data[0];
    assert.equal(afterRes.on_hand, 8);
    assert.equal(afterRes.reserved, 5);
    assert.equal(afterRes.available, 3);

    // AX-071 Reservations list shows active hold of 5
    const holds = await req('GET', `/api/v1/inventory/${invItem.id}/reservations`);
    assert.equal(holds.status, 200);
    assert.equal(holds.body.data.length, 1);
    assert.equal(holds.body.data[0].quantity, 5);

    // Oversell protection: trying to reserve 4 when only 3 available -> 409 INSUFFICIENT_STOCK
    const cart2 = await req('POST', '/api/v1/carts', { customer_id: pool.customerId });
    await req('POST', `/api/v1/carts/${cart2.body.data.id}/items`, {
      variant_id: pool.variantId,
      quantity: 4,
    });
    const oversell = await req('POST', `/api/v1/carts/${cart2.body.data.id}/checkout`, {
      customer_id: pool.customerId,
      shipping_address_id: pool.addressId,
    });
    assert.equal(oversell.status, 409);
    assert.equal(oversell.body.error.code, 'INSUFFICIENT_STOCK');

    // Cross-module: Cancel order1 (AX-057) -> releases reservation back to 8 available!
    const cancel = await req('POST', `/api/v1/orders/${order1.body.data.id}/cancel`);
    assert.equal(cancel.status, 200);
    const afterCancel = (await req('GET', '/api/v1/inventory')).body.data[0];
    assert.equal(afterCancel.reserved, 0);
    assert.equal(afterCancel.available, 8);
  } finally {
    await srv.close();
    await container.close();
  }
});
