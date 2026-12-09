'use strict';

const crudFactory = require('../../utils/crudFactory');
const { z, pagination } = require('../../utils/schemas');

module.exports = crudFactory({
  table: 'payment_methods',
  selectColumns: 'id, name, is_cash, is_active',
  orderBy: 'name',
  filters: ['is_active'],
  insertable: ['name', 'is_cash', 'is_active'],
  updatable: ['name', 'is_cash', 'is_active'],
  writeRoles: ['owner', 'manager'],
  schemas: {
    create: z.object({
      name: z.string().min(1).max(80),
      is_cash: z.boolean().optional(),
      is_active: z.boolean().optional(),
    }),
    update: z.object({
      name: z.string().min(1).max(80).optional(),
      is_cash: z.boolean().optional(),
      is_active: z.boolean().optional(),
    }),
    query: pagination.extend({ is_active: z.coerce.boolean().optional() }),
  },
});
