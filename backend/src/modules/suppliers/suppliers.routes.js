'use strict';

const crudFactory = require('../../utils/crudFactory');
const { z } = require('../../utils/schemas');

module.exports = crudFactory({
  table: 'suppliers',
  selectColumns: 'id, name, phone',
  orderBy: 'name',
  insertable: ['name', 'phone'],
  updatable: ['name', 'phone'],
  writeRoles: ['owner', 'manager', 'storekeeper'],
  schemas: {
    create: z.object({
      name: z.string().min(1).max(160),
      phone: z.string().max(40).nullable().optional(),
    }),
    update: z.object({
      name: z.string().min(1).max(160).optional(),
      phone: z.string().max(40).nullable().optional(),
    }),
  },
});
