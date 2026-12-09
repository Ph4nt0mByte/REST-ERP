'use strict';

const crudFactory = require('../../utils/crudFactory');
const { z } = require('../../utils/schemas');

module.exports = crudFactory({
  table: 'dining_tables',
  selectColumns: 'id, label',
  orderBy: 'label',
  insertable: ['label'],
  updatable: ['label'],
  writeRoles: ['owner', 'manager'],
  schemas: {
    create: z.object({ label: z.string().min(1).max(60) }),
    update: z.object({ label: z.string().min(1).max(60) }),
  },
});
