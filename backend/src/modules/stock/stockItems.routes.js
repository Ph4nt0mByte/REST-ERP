'use strict';

const crudFactory = require('../../utils/crudFactory');
const { z, unitCode, itemKind, pagination } = require('../../utils/schemas');

// current_qty and avg_unit_cost are maintained by the DB (ledger trigger /
// post_purchase), so they are read-only here.
const SELECT =
  'id, category_id, name, kind, unit_code, min_qty, current_qty, avg_unit_cost, is_active, created_at';

const createSchema = z.object({
  name: z.string().min(1).max(160),
  category_id: z.string().uuid().nullable().optional(),
  kind: itemKind.optional(),
  unit_code: unitCode,
  min_qty: z.coerce.number().min(0).optional(),
  is_active: z.boolean().optional(),
});

const updateSchema = z.object({
  name: z.string().min(1).max(160).optional(),
  category_id: z.string().uuid().nullable().optional(),
  kind: itemKind.optional(),
  unit_code: unitCode.optional(),
  min_qty: z.coerce.number().min(0).optional(),
  is_active: z.boolean().optional(),
});

module.exports = crudFactory({
  table: 'stock_items',
  selectColumns: SELECT,
  orderBy: 'name',
  filters: ['category_id', 'kind', 'is_active'],
  insertable: ['name', 'category_id', 'kind', 'unit_code', 'min_qty', 'is_active'],
  updatable: ['name', 'category_id', 'kind', 'unit_code', 'min_qty', 'is_active'],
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
