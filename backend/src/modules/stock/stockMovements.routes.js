'use strict';

const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const authorize = require('../../middleware/authorize');
const { z, pagination } = require('../../utils/schemas');

const router = express.Router();

const SELECT =
  'id, stock_item_id, movement, qty, unit_cost, total_cost, order_id, purchase_id, stock_count_id, reason, created_by, created_at';

// Movement types a user may record by hand. The others ('purchase', 'sale',
// 'packaging', 'count_adjust', 'sale_reversal') are only ever written by the
// database functions so the ledger stays trustworthy.
//
// Stock is storage, so by hand it only goes UP for an opening balance (initial
// setup) or a return of items back into storage; it goes DOWN for waste or a
// return to the supplier. Everyday additions come from purchases, not here.
const ADD_TYPES = ['opening', 'return_to_stock'];
const REMOVE_TYPES = ['waste', 'return_to_supplier'];
// 'manual_adjust' stays accepted as an admin escape hatch (either direction),
// but is no longer offered in the UI.
const MANUAL_TYPES = [...ADD_TYPES, ...REMOVE_TYPES, 'manual_adjust'];

const listQuery = pagination.extend({
  stock_item_id: z.string().uuid().optional(),
  movement: z.string().optional(),
});

const createSchema = z
  .object({
    stock_item_id: z.string().uuid(),
    movement: z.enum(MANUAL_TYPES),
    qty: z.coerce.number().refine((n) => n !== 0, 'qty must not be zero'),
    unit_cost: z.coerce.number().min(0).optional(),
    reason: z.string().max(400).optional(),
  })
  .refine((v) => !(ADD_TYPES.includes(v.movement) && v.qty < 0), {
    message: 'This movement adds stock, so quantity must be positive',
    path: ['qty'],
  })
  .refine((v) => !(REMOVE_TYPES.includes(v.movement) && v.qty > 0), {
    message: 'This movement removes stock, so quantity must be negative',
    path: ['qty'],
  });

// GET /  (ledger, newest first)
router.get(
  '/',
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const where = ['restaurant_id = current_setting(\'app.restaurant_id\')::uuid'];
    const params = [];
    if (req.query.stock_item_id) {
      params.push(req.query.stock_item_id);
      where.push(`stock_item_id = $${params.length}`);
    }
    if (req.query.movement) {
      params.push(req.query.movement);
      where.push(`movement = $${params.length}`);
    }
    params.push(req.query.limit ?? 100, req.query.offset ?? 0);
    const sql = `SELECT ${SELECT} FROM stock_movements
                  WHERE ${where.join(' AND ')}
                  ORDER BY created_at DESC, id DESC
                  LIMIT $${params.length - 1} OFFSET $${params.length}`;
    const { rows } = await req.tenant((c) => c.query(sql, params));
    res.json({ data: rows });
  })
);

// POST /  (manual ledger entry: opening stock, waste, adjustment, return)
router.post(
  '/',
  authorize('owner', 'manager', 'storekeeper'),
  validate({ body: createSchema }),
  asyncHandler(async (req, res) => {
    const { stock_item_id, movement, qty, unit_cost, reason } = req.body;
    const { rows } = await req.tenant((c) =>
      c.query(
        `INSERT INTO stock_movements
            (restaurant_id, stock_item_id, movement, qty, unit_cost, reason, created_by)
         VALUES (
            current_setting('app.restaurant_id')::uuid,
            $1, $2, $3,
            COALESCE($4, (SELECT avg_unit_cost FROM stock_items WHERE id = $1)),
            $5, $6)
         RETURNING ${SELECT}`,
        [stock_item_id, movement, qty, unit_cost ?? null, reason ?? null, req.user.id]
      )
    );
    res.status(201).json({ data: rows[0] });
  })
);

module.exports = router;
