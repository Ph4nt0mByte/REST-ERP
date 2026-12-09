'use strict';

const crudFactory = require('../../utils/crudFactory');
const { z, unitCode, positive, pagination } = require('../../utils/schemas');

// recipe_lines: what one menu item consumes from stock. The composite FKs in
// the schema guarantee the menu item and stock item belong to this restaurant.
const SELECT =
  'id, menu_item_id, stock_item_id, qty, unit_code, waste_percent';

module.exports = crudFactory({
  table: 'recipe_lines',
  selectColumns: SELECT,
  orderBy: 'menu_item_id',
  filters: ['menu_item_id', 'stock_item_id'],
  insertable: ['menu_item_id', 'stock_item_id', 'qty', 'unit_code', 'waste_percent'],
  updatable: ['qty', 'unit_code', 'waste_percent'],
  writeRoles: ['owner', 'manager'],
  schemas: {
    create: z.object({
      menu_item_id: z.string().uuid(),
      stock_item_id: z.string().uuid(),
      qty: positive,
      unit_code: unitCode,
      waste_percent: z.coerce.number().min(0).max(100).optional(),
    }),
    update: z.object({
      qty: positive.optional(),
      unit_code: unitCode.optional(),
      waste_percent: z.coerce.number().min(0).max(100).optional(),
    }),
    query: pagination.extend({
      menu_item_id: z.string().uuid().optional(),
      stock_item_id: z.string().uuid().optional(),
    }),
  },
});
