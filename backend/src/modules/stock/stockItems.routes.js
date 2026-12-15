'use strict';

const crudFactory = require('../../utils/crudFactory');
const { z, unitCode, itemKind, pagination } = require('../../utils/schemas');

// current_qty and avg_unit_cost are maintained by the DB (ledger trigger /
// post_purchase), so they are read-only here. So are the *_custom flags: a DB
// trigger sets them and fills in a general estimate when no own value is given.
const SELECT = `id, category_id, name, kind, unit_code, min_qty, current_qty, avg_unit_cost,
  grams_per_piece, ml_per_piece, grams_per_ml, grams_per_piece_custom, grams_per_ml_custom,
  is_active, created_at`;

// How this item converts between pieces, weight and volume (see migration 0005).
// null = no own value, use the general estimate if there is one.
const measure = z.coerce.number().min(0.0001).max(1000000).nullable().optional();
const measures = { grams_per_piece: measure, ml_per_piece: measure, grams_per_ml: measure };
const MEASURE_COLS = Object.keys(measures);

const createSchema = z.object({
  name: z.string().min(1).max(160),
  category_id: z.string().uuid().nullable().optional(),
  kind: itemKind.optional(),
  unit_code: unitCode,
  min_qty: z.coerce.number().min(0).optional(),
  ...measures,
  is_active: z.boolean().optional(),
});

const updateSchema = z.object({
  name: z.string().min(1).max(160).optional(),
  category_id: z.string().uuid().nullable().optional(),
  kind: itemKind.optional(),
  unit_code: unitCode.optional(),
  min_qty: z.coerce.number().min(0).optional(),
  ...measures,
  is_active: z.boolean().optional(),
});

module.exports = crudFactory({
  table: 'stock_items',
  selectColumns: SELECT,
  orderBy: 'name',
  filters: ['category_id', 'kind', 'is_active'],
  insertable: ['name', 'category_id', 'kind', 'unit_code', 'min_qty', 'is_active', ...MEASURE_COLS],
  updatable: ['name', 'category_id', 'kind', 'unit_code', 'min_qty', 'is_active', ...MEASURE_COLS],
  writeRoles: ['owner', 'manager', 'storekeeper'],
  schemas: {
    create: createSchema,
    update: updateSchema,
    query: pagination.extend({
      category_id: z.string().uuid().optional(),
      kind: itemKind.optional(),
      is_active: z.coerce.boolean().optional(),
    }),
  },
});
