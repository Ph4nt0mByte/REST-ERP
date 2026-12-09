'use strict';

const crudFactory = require('../../utils/crudFactory');
const { z, positive, pagination } = require('../../utils/schemas');

const SELECT =
  'id, category_id, expense_date, description, amount, payment_method_id, created_by, created_at';

module.exports = crudFactory({
  table: 'expenses',
  selectColumns: SELECT,
  orderBy: 'expense_date DESC, created_at DESC',
  filters: ['category_id', 'expense_date'],
  insertable: ['category_id', 'expense_date', 'description', 'amount', 'payment_method_id'],
  updatable: ['category_id', 'expense_date', 'description', 'amount', 'payment_method_id'],
  writeRoles: ['owner', 'manager'],
  schemas: {
    create: z.object({
      category_id: z.string().uuid().nullable().optional(),
      expense_date: z.coerce.date().optional(),
      description: z.string().max(400).nullable().optional(),
      amount: positive,
      payment_method_id: z.string().uuid().nullable().optional(),
    }),
    update: z.object({
      category_id: z.string().uuid().nullable().optional(),
      expense_date: z.coerce.date().optional(),
      description: z.string().max(400).nullable().optional(),
      amount: positive.optional(),
      payment_method_id: z.string().uuid().nullable().optional(),
    }),
    query: pagination.extend({
      category_id: z.string().uuid().optional(),
      expense_date: z.coerce.date().optional(),
    }),
  },
});
