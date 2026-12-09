'use strict';

const ApiError = require('../../utils/ApiError');

const HEAD = `id, ticket_no, business_date, order_type, status, table_id,
  customer_name, customer_phone, delivery_address, waiter_id,
  subtotal, extra_fee, service_charge, discount, vat, total, tip,
  food_cost, packaging_cost, cancel_reason, created_by, created_at, completed_at`;

// Keep an OPEN order's subtotal/total roughly in sync as items change.
// Taxes and service charge are finalised by complete_order() in the DB.
async function recalc(c, orderId) {
  await c.query(
    `UPDATE orders o
        SET subtotal = COALESCE((SELECT SUM(line_total) FROM order_items WHERE order_id = o.id), 0),
            total    = COALESCE((SELECT SUM(line_total) FROM order_items WHERE order_id = o.id), 0)
                       + o.extra_fee - o.discount
      WHERE o.id = $1 AND o.status = 'open'`,
    [orderId]
  );
}

async function assertOpen(c, orderId) {
  const r = await c.query('SELECT status FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
  if (r.rows.length === 0) throw ApiError.notFound('Order not found');
  if (r.rows[0].status !== 'open') throw ApiError.conflict('Order is not open');
}

async function fetchFull(c, orderId) {
  const head = await c.query(`SELECT ${HEAD} FROM orders WHERE id = $1`, [orderId]);
  if (head.rows.length === 0) throw ApiError.notFound('Order not found');
  const items = await c.query(
    `SELECT oi.id, oi.menu_item_id, mi.name, oi.qty, oi.unit_price, oi.line_total, oi.note
       FROM order_items oi JOIN menu_items mi ON mi.id = oi.menu_item_id
      WHERE oi.order_id = $1 ORDER BY mi.name`,
    [orderId]
  );
  const payments = await c.query(
    `SELECT op.id, op.payment_method_id, pm.name AS method, op.amount, op.reference, op.paid_at
       FROM order_payments op JOIN payment_methods pm ON pm.id = op.payment_method_id
      WHERE op.order_id = $1 ORDER BY op.paid_at`,
    [orderId]
  );
  return { ...head.rows[0], items: items.rows, payments: payments.rows };
}

async function list(req, res) {
  const where = ["restaurant_id = current_setting('app.restaurant_id')::uuid"];
  const params = [];
  for (const [col, val] of [
    ['business_date', req.query.business_date],
    ['status', req.query.status],
    ['order_type', req.query.order_type],
    ['table_id', req.query.table_id],
  ]) {
    if (val !== undefined) {
      params.push(val);
      where.push(`${col} = $${params.length}`);
    }
  }
  params.push(req.query.limit ?? 100, req.query.offset ?? 0);
  const { rows } = await req.tenant((c) =>
    c.query(
      `SELECT ${HEAD} FROM orders WHERE ${where.join(' AND ')}
        ORDER BY business_date DESC, ticket_no DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    )
  );
  res.json({ data: rows });
}

async function getOne(req, res) {
  const data = await req.tenant((c) => fetchFull(c, req.params.id));
  res.json({ data });
}

async function insertItems(c, orderId, orderType, items) {
  for (const it of items) {
    await c.query(
      `INSERT INTO order_items (restaurant_id, order_id, menu_item_id, qty, unit_price, note)
       SELECT current_setting('app.restaurant_id')::uuid, $1, mi.id, $2,
              COALESCE($3, CASE WHEN $4 <> 'dine_in'
                                THEN COALESCE(mi.takeaway_price, mi.price)
                                ELSE mi.price END),
              $5
         FROM menu_items mi WHERE mi.id = $6`,
      [orderId, it.qty, it.unit_price ?? null, orderType, it.note ?? null, it.menu_item_id]
    );
  }
}

async function create(req, res) {
  const b = req.body;
  const orderType = b.order_type || 'dine_in';
  const data = await req.tenant(async (c) => {
    const head = await c.query(
      `INSERT INTO orders
          (restaurant_id, ticket_no, business_date, order_type, table_id,
           customer_name, customer_phone, delivery_address, waiter_id, discount, tip, created_by)
       VALUES (
          current_setting('app.restaurant_id')::uuid,
          next_ticket_no(current_setting('app.restaurant_id')::uuid, COALESCE($1, current_date)),
          COALESCE($1, current_date), $2, $3, $4, $5, $6, $7, COALESCE($8,0), COALESCE($9,0), $10)
       RETURNING id`,
      [
        b.business_date ?? null,
        orderType,
        b.table_id ?? null,
        b.customer_name ?? null,
        b.customer_phone ?? null,
        b.delivery_address ?? null,
        b.waiter_id ?? null,
        b.discount ?? null,
        b.tip ?? null,
        req.user.id,
      ]
    );
    const orderId = head.rows[0].id;
    if (b.items && b.items.length) await insertItems(c, orderId, orderType, b.items);
    await recalc(c, orderId);
    return fetchFull(c, orderId);
  });
  res.status(201).json({ data });
}

async function update(req, res) {
  const allowed = [
    'table_id',
    'customer_name',
    'customer_phone',
    'delivery_address',
    'waiter_id',
    'discount',
    'tip',
  ];
  const data = await req.tenant(async (c) => {
    await assertOpen(c, req.params.id);
    const sets = [];
    const params = [];
    for (const col of allowed) {
      if (req.body[col] !== undefined) {
        params.push(req.body[col]);
        sets.push(`${col} = $${params.length}`);
      }
    }
    if (sets.length) {
      params.push(req.params.id);
      await c.query(`UPDATE orders SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
    }
    await recalc(c, req.params.id);
    return fetchFull(c, req.params.id);
  });
  res.json({ data });
}

async function addItem(req, res) {
  const data = await req.tenant(async (c) => {
    await assertOpen(c, req.params.id);
    const o = await c.query('SELECT order_type FROM orders WHERE id = $1', [req.params.id]);
    await insertItems(c, req.params.id, o.rows[0].order_type, [req.body]);
    await recalc(c, req.params.id);
    return fetchFull(c, req.params.id);
  });
  res.status(201).json({ data });
}

async function updateItem(req, res) {
  const data = await req.tenant(async (c) => {
    await assertOpen(c, req.params.id);
    const sets = [];
    const params = [];
    for (const col of ['qty', 'unit_price', 'note']) {
      if (req.body[col] !== undefined) {
        params.push(req.body[col]);
        sets.push(`${col} = $${params.length}`);
      }
    }
    if (sets.length === 0) throw ApiError.badRequest('No updatable fields provided');
    params.push(req.params.itemId, req.params.id);
    const r = await c.query(
      `UPDATE order_items SET ${sets.join(', ')}
        WHERE id = $${params.length - 1} AND order_id = $${params.length}`,
      params
    );
    if (r.rowCount === 0) throw ApiError.notFound('Order item not found');
    await recalc(c, req.params.id);
    return fetchFull(c, req.params.id);
  });
  res.json({ data });
}

async function removeItem(req, res) {
  const data = await req.tenant(async (c) => {
    await assertOpen(c, req.params.id);
    const r = await c.query('DELETE FROM order_items WHERE id = $1 AND order_id = $2', [
      req.params.itemId,
      req.params.id,
    ]);
    if (r.rowCount === 0) throw ApiError.notFound('Order item not found');
    await recalc(c, req.params.id);
    return fetchFull(c, req.params.id);
  });
  res.json({ data });
}

async function addPayment(req, res) {
  const { payment_method_id, amount, reference } = req.body;
  const data = await req.tenant(async (c) => {
    const exists = await c.query('SELECT 1 FROM orders WHERE id = $1', [req.params.id]);
    if (exists.rows.length === 0) throw ApiError.notFound('Order not found');
    await c.query(
      `INSERT INTO order_payments (restaurant_id, order_id, payment_method_id, amount, reference)
       VALUES (current_setting('app.restaurant_id')::uuid, $1, $2, $3, $4)`,
      [req.params.id, payment_method_id, amount, reference ?? null]
    );
    return fetchFull(c, req.params.id);
  });
  res.status(201).json({ data });
}

async function removePayment(req, res) {
  const data = await req.tenant(async (c) => {
    const r = await c.query('DELETE FROM order_payments WHERE id = $1 AND order_id = $2', [
      req.params.paymentId,
      req.params.id,
    ]);
    if (r.rowCount === 0) throw ApiError.notFound('Payment not found');
    return fetchFull(c, req.params.id);
  });
  res.json({ data });
}

/** Complete the order: deduct recipe + packaging stock, finalise totals. */
async function complete(req, res) {
  const data = await req.tenant(async (c) => {
    await c.query('SELECT complete_order($1, $2)', [req.params.id, req.user.id]);
    return fetchFull(c, req.params.id);
  });
  res.json({ data });
}

/** Cancel the order; returns stock if it had already been completed. */
async function cancel(req, res) {
  const data = await req.tenant(async (c) => {
    await c.query('SELECT cancel_order($1, $2, $3)', [
      req.params.id,
      req.body.reason,
      req.user.id,
    ]);
    return fetchFull(c, req.params.id);
  });
  res.json({ data });
}

module.exports = {
  list,
  getOne,
  create,
  update,
  addItem,
  updateItem,
  removeItem,
  addPayment,
  removePayment,
  complete,
  cancel,
};
