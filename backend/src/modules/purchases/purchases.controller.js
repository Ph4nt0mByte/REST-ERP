'use strict';

const ApiError = require('../../utils/ApiError');

const HEAD =
  'id, supplier_id, purchase_date, invoice_no, payment_method_id, total, is_posted, created_by, created_at';
const LINE = 'id, stock_item_id, qty, unit_code, unit_price, line_total';

async function list(req, res) {
  const where = ["p.restaurant_id = current_setting('app.restaurant_id')::uuid"];
  const params = [];
  if (req.query.supplier_id) {
    params.push(req.query.supplier_id);
    where.push(`p.supplier_id = $${params.length}`);
  }
  if (req.query.is_posted !== undefined) {
    params.push(req.query.is_posted);
    where.push(`p.is_posted = $${params.length}`);
  }
  params.push(req.query.limit ?? 100, req.query.offset ?? 0);
  // Also return how much of each purchase is food (ingredients + drinks) vs
  // non-food (packaging + tools) so the page can split them into tabs.
  const { rows } = await req.tenant((c) =>
    c.query(
      `SELECT ${HEAD.split(', ')
        .map((col) => `p.${col}`)
        .join(', ')},
              COALESCE(f.food_total, 0)    AS food_total,
              COALESCE(f.nonfood_total, 0) AS nonfood_total
         FROM purchases p
         LEFT JOIN (
              SELECT pl.purchase_id,
                     SUM(pl.line_total) FILTER (WHERE si.kind IN ('ingredient','drink'))   AS food_total,
                     SUM(pl.line_total) FILTER (WHERE si.kind IN ('packaging','other'))    AS nonfood_total
                FROM purchase_lines pl
                JOIN stock_items si ON si.id = pl.stock_item_id
               GROUP BY pl.purchase_id
         ) f ON f.purchase_id = p.id
        WHERE ${where.join(' AND ')}
        ORDER BY p.purchase_date DESC, p.created_at DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    )
  );
  res.json({ data: rows });
}

async function getOne(req, res) {
  const data = await req.tenant(async (c) => {
    const head = await c.query(`SELECT ${HEAD} FROM purchases WHERE id = $1`, [req.params.id]);
    if (head.rows.length === 0) throw ApiError.notFound('Purchase not found');
    const lines = await c.query(
      `SELECT pl.${LINE.split(', ').join(', pl.')}, si.name AS stock_item_name, si.kind AS stock_item_kind
         FROM purchase_lines pl
         JOIN stock_items si ON si.id = pl.stock_item_id
        WHERE pl.purchase_id = $1
        ORDER BY si.name`,
      [req.params.id]
    );
    return { ...head.rows[0], lines: lines.rows };
  });
  res.json({ data });
}

/** Create a draft purchase (not posted) with optional lines. */
async function create(req, res) {
  const { supplier_id, purchase_date, invoice_no, payment_method_id, lines = [] } = req.body;
  const data = await req.tenant(async (c) => {
    const head = await c.query(
      `INSERT INTO purchases
          (restaurant_id, supplier_id, purchase_date, invoice_no, payment_method_id, created_by)
       VALUES (current_setting('app.restaurant_id')::uuid, $1, COALESCE($2, current_date), $3, $4, $5)
       RETURNING ${HEAD}`,
      [
        supplier_id ?? null,
        purchase_date ?? null,
        invoice_no ?? null,
        payment_method_id ?? null,
        req.user.id,
      ]
    );
    const purchase = head.rows[0];
    for (const l of lines) {
      await c.query(
        `INSERT INTO purchase_lines
            (restaurant_id, purchase_id, stock_item_id, qty, unit_code, unit_price)
         VALUES (current_setting('app.restaurant_id')::uuid, $1, $2, $3, $4, $5)`,
        [purchase.id, l.stock_item_id, l.qty, l.unit_code, l.unit_price]
      );
    }
    const out = await c.query(`SELECT ${LINE} FROM purchase_lines WHERE purchase_id = $1`, [
      purchase.id,
    ]);
    return { ...purchase, lines: out.rows };
  });
  res.status(201).json({ data });
}

async function update(req, res) {
  const allowed = ['supplier_id', 'purchase_date', 'invoice_no', 'payment_method_id'];
  const data = await req.tenant(async (c) => {
    const cur = await c.query('SELECT is_posted FROM purchases WHERE id = $1 FOR UPDATE', [
      req.params.id,
    ]);
    if (cur.rows.length === 0) throw ApiError.notFound('Purchase not found');
    if (cur.rows[0].is_posted) throw ApiError.conflict('Posted purchase cannot be edited');

    const sets = [];
    const params = [];
    for (const col of allowed) {
      if (req.body[col] !== undefined) {
        params.push(req.body[col]);
        sets.push(`${col} = $${params.length}`);
      }
    }
    if (sets.length === 0) throw ApiError.badRequest('No updatable fields provided');
    params.push(req.params.id);
    const r = await c.query(
      `UPDATE purchases SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING ${HEAD}`,
      params
    );
    return r.rows[0];
  });
  res.json({ data });
}

/** Replace all lines of a draft purchase. */
async function setLines(req, res) {
  const { lines } = req.body;
  const data = await req.tenant(async (c) => {
    const cur = await c.query('SELECT is_posted FROM purchases WHERE id = $1 FOR UPDATE', [
      req.params.id,
    ]);
    if (cur.rows.length === 0) throw ApiError.notFound('Purchase not found');
    if (cur.rows[0].is_posted) throw ApiError.conflict('Posted purchase cannot be edited');

    await c.query('DELETE FROM purchase_lines WHERE purchase_id = $1', [req.params.id]);
    for (const l of lines) {
      await c.query(
        `INSERT INTO purchase_lines
            (restaurant_id, purchase_id, stock_item_id, qty, unit_code, unit_price)
         VALUES (current_setting('app.restaurant_id')::uuid, $1, $2, $3, $4, $5)`,
        [req.params.id, l.stock_item_id, l.qty, l.unit_code, l.unit_price]
      );
    }
    const out = await c.query(`SELECT ${LINE} FROM purchase_lines WHERE purchase_id = $1`, [
      req.params.id,
    ]);
    return out.rows;
  });
  res.json({ data });
}

/** Post the purchase: adds stock and updates weighted-average cost. */
async function post(req, res) {
  await req.tenant((c) => c.query('SELECT post_purchase($1, $2)', [req.params.id, req.user.id]));
  const { rows } = await req.tenant((c) =>
    c.query(`SELECT ${HEAD} FROM purchases WHERE id = $1`, [req.params.id])
  );
  res.json({ data: rows[0] });
}

async function remove(req, res) {
  const { rowCount } = await req.tenant((c) =>
    c.query('DELETE FROM purchases WHERE id = $1 AND is_posted = false', [req.params.id])
  );
  if (rowCount === 0) throw ApiError.conflict('Purchase not found or already posted');
  res.status(204).send();
}

module.exports = { list, getOne, create, update, setLines, post, remove };
