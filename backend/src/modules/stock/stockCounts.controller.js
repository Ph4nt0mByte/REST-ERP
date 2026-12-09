'use strict';

const ApiError = require('../../utils/ApiError');

const HEAD = 'id, count_date, is_posted, counted_by, note';

async function list(req, res) {
  const { rows } = await req.tenant((c) =>
    c.query(`SELECT ${HEAD} FROM stock_counts ORDER BY count_date DESC, id`)
  );
  res.json({ data: rows });
}

async function getOne(req, res) {
  const data = await req.tenant(async (c) => {
    const head = await c.query(`SELECT ${HEAD} FROM stock_counts WHERE id = $1`, [req.params.id]);
    if (head.rows.length === 0) throw ApiError.notFound('Stock count not found');
    const lines = await c.query(
      `SELECT l.stock_item_id, si.name, si.unit_code,
              l.system_qty, l.counted_qty, l.difference
         FROM stock_count_lines l
         JOIN stock_items si ON si.id = l.stock_item_id
        WHERE l.stock_count_id = $1
        ORDER BY si.name`,
      [req.params.id]
    );
    return { ...head.rows[0], lines: lines.rows };
  });
  res.json({ data });
}

async function create(req, res) {
  const { count_date, note } = req.body;
  const { rows } = await req.tenant((c) =>
    c.query(
      `INSERT INTO stock_counts (restaurant_id, count_date, note, counted_by)
       VALUES (current_setting('app.restaurant_id')::uuid, COALESCE($1, current_date), $2, $3)
       RETURNING ${HEAD}`,
      [count_date ?? null, note ?? null, req.user.id]
    )
  );
  res.status(201).json({ data: rows[0] });
}

/**
 * Replace the counted lines. `system_qty` is snapshotted from the current
 * stock level at submit time; the client only sends what was physically
 * counted.
 */
async function setLines(req, res) {
  const { lines } = req.body;
  const data = await req.tenant(async (c) => {
    const head = await c.query('SELECT is_posted FROM stock_counts WHERE id = $1 FOR UPDATE', [
      req.params.id,
    ]);
    if (head.rows.length === 0) throw ApiError.notFound('Stock count not found');
    if (head.rows[0].is_posted) throw ApiError.conflict('Count already posted');

    await c.query('DELETE FROM stock_count_lines WHERE stock_count_id = $1', [req.params.id]);

    for (const line of lines) {
      await c.query(
        `INSERT INTO stock_count_lines
            (restaurant_id, stock_count_id, stock_item_id, system_qty, counted_qty)
         VALUES (
            current_setting('app.restaurant_id')::uuid,
            $1, $2,
            (SELECT current_qty FROM stock_items WHERE id = $2),
            $3)`,
        [req.params.id, line.stock_item_id, line.counted_qty]
      );
    }

    const out = await c.query(
      `SELECT stock_item_id, system_qty, counted_qty, difference
         FROM stock_count_lines WHERE stock_count_id = $1`,
      [req.params.id]
    );
    return out.rows;
  });
  res.json({ data });
}

async function post(req, res) {
  await req.tenant((c) => c.query('SELECT post_stock_count($1, $2)', [req.params.id, req.user.id]));
  res.json({ data: { id: req.params.id, is_posted: true } });
}

async function remove(req, res) {
  const { rowCount } = await req.tenant((c) =>
    c.query('DELETE FROM stock_counts WHERE id = $1 AND is_posted = false', [req.params.id])
  );
  if (rowCount === 0) throw ApiError.conflict('Count not found or already posted');
  res.status(204).send();
}

module.exports = { list, getOne, create, setLines, post, remove };
