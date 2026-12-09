'use strict';

const crudFactory = require('../../utils/crudFactory');
const { z, money, pagination } = require('../../utils/schemas');

const SELECT =
  'id, category_id, name, price, takeaway_price, is_available, created_at';

module.exports = crudFactory({
  table: 'menu_items',
  selectColumns: SELECT,
  orderBy: 'name',
  filters: ['category_id', 'is_available'],
  insertable: ['name', 'category_id', 'price', 'takeaway_price', 'is_available'],
  updatable: ['name', 'category_id', 'price', 'takeaway_price', 'is_available'],
  writeRoles: ['owner', 'manager'],
  schemas: {
    create: z.object({
      name: z.string().min(1).max(160),
      category_id: z.string().uuid().nullable().optional(),
      price: money,
      takeaway_price: money.nullable().optional(),
      is_available: z.boolean().optional(),
    }),
    update: z.object({
      name: z.string().min(1).max(160).optional(),
      category_id: z.string().uuid().nullable().optional(),
      price: money.optional(),
      takeaway_price: money.nullable().optional(),
      is_available: z.boolean().optional(),
    }),
    query: pagination.extend({
      category_id: z.string().uuid().optional(),
      is_available: z.coerce.boolean().optional(),
    }),
  },
});
