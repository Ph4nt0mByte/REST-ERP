'use strict';

const crudFactory = require('../../utils/crudFactory');
const { z } = require('../../utils/schemas');

module.exports = crudFactory({
  table: 'dining_tables',
  selectColumns: 'id, label, waiter_id',
  orderBy: 'label',
  insertable: ['label', 'waiter_id'],
  updatable: ['label', 'waiter_id'],
  writeRoles: ['owner', 'manager'],
  schemas: {
    create: z.object({
      label: z.string().min(1).max(60),
      waiter_id: z.string().uuid().nullable().optional(),
    }),
    update: z.object({
      label: z.string().min(1).max(60).optional(),
      waiter_id: z.string().uuid().nullable().optional(),
    }),
  },
});
