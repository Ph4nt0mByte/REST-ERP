'use strict';

const crudFactory = require('../../utils/crudFactory');
const { z, money, pagination } = require('../../utils/schemas');

const SELECT =
  'id, staff_id, period_month, base_amount, bonus, deduction, paid_amount, paid_on';

module.exports = crudFactory({
  table: 'salary_payments',
  selectColumns: SELECT,
  orderBy: 'paid_on DESC',
  filters: ['staff_id'],
  insertable: ['staff_id', 'period_month', 'base_amount', 'bonus', 'deduction', 'paid_on'],
  updatable: ['period_month', 'base_amount', 'bonus', 'deduction', 'paid_on'],
  writeRoles: ['owner', 'manager'],
  schemas: {
    create: z.object({
      staff_id: z.string().uuid(),
      period_month: z.coerce.date(),
      base_amount: money.optional(),
      bonus: money.optional(),
      deduction: money.optional(),
      paid_on: z.coerce.date().optional(),
    }),
    update: z.object({
      period_month: z.coerce.date().optional(),
      base_amount: money.optional(),
      bonus: money.optional(),
      deduction: money.optional(),
      paid_on: z.coerce.date().optional(),
    }),
    query: pagination.extend({ staff_id: z.string().uuid().optional() }),
  },
});
