'use strict';

const crudFactory = require('../../utils/crudFactory');
const { z } = require('../../utils/schemas');

module.exports = crudFactory({
  table: 'menu_categories',
  selectColumns: 'id, name, sort_order',
  orderBy: 'sort_order, name',
  insertable: ['name', 'sort_order'],
  updatable: ['name', 'sort_order'],
  writeRoles: ['owner', 'manager'],
  schemas: {
    create: z.object({
      name: z.string().min(1).max(120),
      sort_order: z.coerce.number().int().optional(),
    }),
    update: z.object({
      name: z.string().min(1).max(120).optional(),
      sort_order: z.coerce.number().int().optional(),
    }),
  },
});
