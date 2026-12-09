'use strict';

const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const authorize = require('../../middleware/authorize');
const ApiError = require('../../utils/ApiError');
const { z, money } = require('../../utils/schemas');

const router = express.Router();

const SELECT =
  'restaurant_id, business_date, opening_cash, expected_cash, counted_cash, difference, closed_by, closed_at, note';

const dateParam = z.object({ business_date: z.coerce.date() });

// GET /  (list recent closings)
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { rows } = await req.tenant((c) =>
      c.query(`SELECT ${SELECT} FROM daily_closings ORDER BY business_date DESC LIMIT 60`)
    );
    res.json({ data: rows });
  })
);

// GET /:business_date
router.get(
  '/:business_date',
  validate({ params: dateParam }),
  asyncHandler(async (req, res) => {
    const { rows } = await req.tenant((c) =>
      c.query(`SELECT ${SELECT} FROM daily_closings WHERE business_date = $1`, [
        req.params.business_date,
      ])
    );
    if (rows.length === 0) throw ApiError.notFound('No closing for that date');
    res.json({ data: rows[0] });
  })
);

// GET /:business_date/expected  (compute expected cash without saving)
router.get(
  '/:business_date/expected',
  validate({ params: dateParam }),
  asyncHandler(async (req, res) => {
    const data = await req.tenant((c) => computeExpected(c, req.params.business_date));
    res.json({ data });
  })
);

// PUT /:business_date  (upsert; recomputes expected_cash from the ledgers)
router.put(
  '/:business_date',
  authorize('owner', 'manager', 'cashier'),
  validate({
    params: dateParam,
    body: z.object({
      opening_cash: money.optional(),
      counted_cash: money.optional(),
      note: z.string().max(400).nullable().optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { opening_cash = 0, counted_cash = 0, note } = req.body;
    const data = await req.tenant(async (c) => {
      const expected = await computeExpected(c, req.params.business_date, opening_cash);
      const { rows } = await c.query(
        `INSERT INTO daily_closings
            (restaurant_id, business_date, opening_cash, expected_cash, counted_cash, closed_by, note)
         VALUES (current_setting('app.restaurant_id')::uuid, $1, $2, $3, $4, $5, $6)
         ON CONFLICT (restaurant_id, business_date) DO UPDATE
           SET opening_cash = EXCLUDED.opening_cash,
               expected_cash = EXCLUDED.expected_cash,
               counted_cash = EXCLUDED.counted_cash,
               closed_by = EXCLUDED.closed_by,
               note = EXCLUDED.note,
               closed_at = now()
         RETURNING ${SELECT}`,
        [req.params.business_date, opening_cash, expected.expected_cash, counted_cash, req.user.id, note ?? null]
      );
      return rows[0];
    });
    res.json({ data });
  })
);

// expected_cash = opening_cash + cash sales - cash expenses (for the date)
async function computeExpected(c, businessDate, openingCash = 0) {
  const sales = await c.query(
    `SELECT COALESCE(SUM(op.amount),0) AS cash_sales
       FROM order_payments op
       JOIN orders o ON o.id = op.order_id AND o.status = 'completed' AND o.business_date = $1
       JOIN payment_methods pm ON pm.id = op.payment_method_id AND pm.is_cash = true`,
    [businessDate]
  );
  const expenses = await c.query(
    `SELECT COALESCE(SUM(e.amount),0) AS cash_expenses
       FROM expenses e
       JOIN payment_methods pm ON pm.id = e.payment_method_id AND pm.is_cash = true
      WHERE e.expense_date = $1`,
    [businessDate]
  );
  const cashSales = Number(sales.rows[0].cash_sales);
  const cashExpenses = Number(expenses.rows[0].cash_expenses);
  return {
    business_date: businessDate,
    opening_cash: Number(openingCash),
    cash_sales: cashSales,
    cash_expenses: cashExpenses,
    expected_cash: Number(openingCash) + cashSales - cashExpenses,
  };
}

module.exports = router;
