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

// Per-menu-item stock availability: can each dish be made from current stock,
// and which ingredients are low (at/below their minimum) or out (not enough for
// one serving). Runs inside the tenant transaction, so RLS scopes it.
router.get(
  '/menu-availability',
  asyncHandler(async (req, res) => {
    const data = await req.tenant(async (c) => {
      const items = (await c.query('SELECT id FROM menu_items')).rows;
      const lines = (
        await c.query(
          `SELECT mi.id AS menu_item_id,
                  si.name AS ing_name,
                  si.current_qty::float AS current_qty,
                  si.min_qty::float     AS min_qty,
                  (convert_qty(rl.qty, rl.unit_code, si.unit_code)
                     * (1 + rl.waste_percent / 100))::float AS need
             FROM menu_items mi
             JOIN recipe_lines rl ON rl.menu_item_id = mi.id
             JOIN stock_items  si ON si.id = rl.stock_item_id`
        )
      ).rows;

      const byItem = {};
      for (const it of items) {
        byItem[it.id] = {
          menu_item_id: it.id,
          has_recipe: false,
          makeable: true,
          low: false,
          servings: null,
          out_names: [],
          low_names: [],
        };
      }
      for (const r of lines) {
        const o = byItem[r.menu_item_id];
        if (!o) continue;
        o.has_recipe = true;
        const serv = r.need > 0 ? Math.floor(r.current_qty / r.need) : null;
        if (serv != null) o.servings = o.servings == null ? serv : Math.min(o.servings, serv);
        if (r.current_qty < r.need) {
          o.makeable = false;
          o.out_names.push(r.ing_name);
        } else if (r.current_qty <= r.min_qty) {
          o.low = true;
          o.low_names.push(r.ing_name);
        }
      }
      return Object.values(byItem);
    });
    res.json({ data });
  })
);

// Availability for the order screen: per menu item, whether its ingredients
// cover one serving and whether its takeaway packaging is in stock, plus the
// order-wide takeaway packaging (e.g. carry bag). Runs inside the tenant tx.
router.get(
  '/order-availability',
  asyncHandler(async (req, res) => {
    const data = await req.tenant(async (c) => {
      const items = (await c.query('SELECT id FROM menu_items')).rows;
      const ing = (
        await c.query(
          `SELECT mi.id AS menu_item_id, si.name AS ing_name,
                  si.current_qty::float AS current_qty, si.min_qty::float AS min_qty,
                  (convert_qty(rl.qty, rl.unit_code, si.unit_code)
                     * (1 + rl.waste_percent / 100))::float AS need
             FROM menu_items mi
             JOIN recipe_lines rl ON rl.menu_item_id = mi.id
             JOIN stock_items  si ON si.id = rl.stock_item_id`
        )
      ).rows;
      const packItem = (
        await c.query(
          `SELECT pr.menu_item_id, si.name AS pack_name,
                  si.current_qty::float AS current_qty, pr.qty::float AS need
             FROM packaging_rules_item pr
             JOIN stock_items si ON si.id = pr.stock_item_id
            WHERE pr.order_type = 'takeaway'`
        )
      ).rows;
      const packOrder = (
        await c.query(
          `SELECT si.name AS pack_name, si.current_qty::float AS current_qty, po.qty::float AS need
             FROM packaging_rules_order po
             JOIN stock_items si ON si.id = po.stock_item_id
            WHERE po.order_type = 'takeaway'`
        )
      ).rows;

      const byItem = {};
      for (const it of items) {
        byItem[it.id] = {
          menu_item_id: it.id,
          has_recipe: false,
          ing_ok: true,
          low: false,
          ing_out: [],
          pack_out: [],
        };
      }
      for (const r of ing) {
        const o = byItem[r.menu_item_id];
        if (!o) continue;
        o.has_recipe = true;
        if (r.current_qty < r.need) {
          o.ing_ok = false;
          o.ing_out.push(r.ing_name);
        } else if (r.current_qty <= r.min_qty) {
          o.low = true;
        }
      }
      for (const r of packItem) {
        const o = byItem[r.menu_item_id];
        if (!o) continue;
        if (r.current_qty < r.need) o.pack_out.push(r.pack_name);
      }

      const order_pack = { ok: true, out: [] };
      for (const r of packOrder) {
        if (r.current_qty < r.need) {
          order_pack.ok = false;
          order_pack.out.push(r.pack_name);
        }
      }

      return { items: Object.values(byItem), order_pack };
    });
    res.json({ data });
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
