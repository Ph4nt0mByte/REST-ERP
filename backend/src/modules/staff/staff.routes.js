'use strict';

const crudFactory = require('../../utils/crudFactory');
const { z, money, pagination } = require('../../utils/schemas');

const SELECT =
  'id, user_id, full_name, phone, position, monthly_salary, pay_day, hired_on, is_active, notes';

module.exports = crudFactory({
  table: 'staff',
  selectColumns: SELECT,
  orderBy: 'full_name',
  filters: ['is_active'],
  insertable: [
    'user_id',
    'full_name',
    'phone',
    'position',
    'monthly_salary',
    'pay_day',
    'hired_on',
    'is_active',
    'notes',
  ],
  updatable: [
    'user_id',
    'full_name',
    'phone',
    'position',
    'monthly_salary',
    'pay_day',
    'hired_on',
    'is_active',
    'notes',
  ],
  writeRoles: ['owner', 'manager'],
  schemas: {
    create: z.object({
      user_id: z.string().uuid().nullable().optional(),
      full_name: z.string().min(1).max(120),
      phone: z.string().max(40).nullable().optional(),
      position: z.string().max(80).nullable().optional(),
      monthly_salary: money.optional(),
      pay_day: z.coerce.number().int().min(1).max(31).nullable().optional(),
      hired_on: z.coerce.date().nullable().optional(),
      is_active: z.boolean().optional(),
      notes: z.string().max(400).nullable().optional(),
    }),
    update: z.object({
      user_id: z.string().uuid().nullable().optional(),
      full_name: z.string().min(1).max(120).optional(),
      phone: z.string().max(40).nullable().optional(),
      position: z.string().max(80).nullable().optional(),
      monthly_salary: money.optional(),
      pay_day: z.coerce.number().int().min(1).max(31).nullable().optional(),
      hired_on: z.coerce.date().nullable().optional(),
      is_active: z.boolean().optional(),
      notes: z.string().max(400).nullable().optional(),
    }),
    query: pagination.extend({ is_active: z.coerce.boolean().optional() }),
  },
});
