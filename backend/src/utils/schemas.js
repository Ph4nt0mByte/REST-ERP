'use strict';

const { z } = require('zod');

// Reusable Zod pieces.
const uuid = z.string().uuid();

const idParam = z.object({ id: uuid });

// Coerce querystring numbers; clamp pagination to sane bounds.
const pagination = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

const money = z.coerce.number().min(0);
const positive = z.coerce.number().positive();
const nonNegative = z.coerce.number().min(0);

const unitCode = z.enum(['kg', 'g', 'l', 'ml', 'pcs']);
const orderType = z.enum(['dine_in', 'takeaway', 'delivery']);
const itemKind = z.enum(['ingredient', 'packaging', 'drink', 'other']);
const userRole = z.enum(['owner', 'manager', 'cashier', 'waiter', 'kitchen', 'storekeeper']);

module.exports = {
  z,
  uuid,
  idParam,
  pagination,
  money,
  positive,
  nonNegative,
  unitCode,
  orderType,
  itemKind,
  userRole,
};
