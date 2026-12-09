'use strict';

const crudFactory = require('../../utils/crudFactory');
const { z } = require('../../utils/schemas');

module.exports = crudFactory({
  table: 'stock_categories',
  selectColumns: 'id, name',
  orderBy: 'name',
  insertable: ['name'],
  updatable: ['name'],
  writeRoles: ['owner', 'manager', 'storekeeper'],
  schemas: {
    create: z.object({ name: z.string().min(1).max(120) }),
    update: z.object({ name: z.string().min(1).max(120) }),
  },
});
