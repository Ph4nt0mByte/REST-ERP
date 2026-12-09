'use strict';

const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const { z } = require('../../utils/schemas');

const router = express.Router();

// The reporting views run as their owner, which bypasses RLS, so EVERY query
// here filters by the tenant explicitly. This is the tenant boundary for
// reports — never remove it.
const TENANT = "restaurant_id = current_setting('app.restaurant_id')::uuid";

const dateRange = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

function rangeClause(query, params, col = 'business_date') {
  const clauses = [];
  if (query.from) {
    params.push(query.from);
    clauses.push(`${col} >= $${params.length}`);
  }
  if (query.to) {
    params.push(query.to);
    clauses.push(`${col} <= $${params.length}`);
  }
  return clauses;
}

// Daily summary (the old DASHBOARD sheet).
router.get(
  '/daily-summary',
  validate({ query: dateRange }),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [TENANT, ...rangeClause(req.query, params)];
    const { rows } = await req.tenant((c) =>
      c.query(
        `SELECT * FROM v_daily_summary WHERE ${where.join(' AND ')} ORDER BY business_date DESC`,
        params
      )
    );
    res.json({ data: rows });
  })
);

// Low-stock alerts.
router.get(
  '/low-stock',
  asyncHandler(async (req, res) => {
    const { rows } = await req.tenant((c) =>
      c.query(`SELECT * FROM v_low_stock WHERE ${TENANT} ORDER BY name`)
    );
    res.json({ data: rows });
  })
);

// Recipe cost / food-cost % per menu item.
router.get(
  '/menu-cost',
  asyncHandler(async (req, res) => {
    const { rows } = await req.tenant((c) =>
      c.query(`SELECT * FROM v_menu_cost WHERE ${TENANT} ORDER BY name`)
    );
    res.json({ data: rows });
  })
);

// Sales by payment method per day.
router.get(
  '/daily-payments',
  validate({ query: dateRange }),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [TENANT, ...rangeClause(req.query, params)];
    const { rows } = await req.tenant((c) =>
      c.query(
        `SELECT * FROM v_daily_payments WHERE ${where.join(' AND ')}
          ORDER BY business_date DESC, method`,
        params
      )
    );
    res.json({ data: rows });
  })
);

// Best sellers / item sales.
router.get(
  '/item-sales',
  validate({ query: dateRange }),
  asyncHandler(async (req, res) => {
    const params = [];
    const where = [TENANT, ...rangeClause(req.query, params)];
    const { rows } = await req.tenant((c) =>
      c.query(
        `SELECT * FROM v_item_sales WHERE ${where.join(' AND ')}
          ORDER BY qty DESC`,
        params
      )
    );
    res.json({ data: rows });
  })
);

module.exports = router;
