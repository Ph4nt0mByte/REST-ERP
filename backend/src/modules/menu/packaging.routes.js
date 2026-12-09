'use strict';

const express = require('express');
const crudFactory = require('../../utils/crudFactory');
const { z, positive, pagination } = require('../../utils/schemas');

// Packaging order types exclude dine-in (enforced by a CHECK in the schema).
const takeawayType = z.enum(['takeaway', 'delivery']);

// Per menu-item packaging: e.g. 1 takeaway burger -> 1 box + 1 napkin.
const itemRouter = crudFactory({
  table: 'packaging_rules_item',
  selectColumns: 'id, menu_item_id, order_type, stock_item_id, qty',
  orderBy: 'menu_item_id',
  filters: ['menu_item_id', 'order_type'],
  insertable: ['menu_item_id', 'order_type', 'stock_item_id', 'qty'],
  updatable: ['qty'],
  writeRoles: ['owner', 'manager'],
  schemas: {
    create: z.object({
      menu_item_id: z.string().uuid(),
      order_type: takeawayType,
      stock_item_id: z.string().uuid(),
      qty: positive,
    }),
    update: z.object({ qty: positive }),
    query: pagination.extend({
      menu_item_id: z.string().uuid().optional(),
      order_type: takeawayType.optional(),
    }),
  },
});

// Per-order packaging: e.g. every takeaway order -> 1 carry bag.
const orderRouter = crudFactory({
  table: 'packaging_rules_order',
  selectColumns: 'id, order_type, stock_item_id, qty',
  orderBy: 'order_type',
  filters: ['order_type'],
  insertable: ['order_type', 'stock_item_id', 'qty'],
  updatable: ['qty'],
  writeRoles: ['owner', 'manager'],
  schemas: {
    create: z.object({
      order_type: takeawayType,
      stock_item_id: z.string().uuid(),
      qty: positive,
    }),
    update: z.object({ qty: positive }),
    query: pagination.extend({ order_type: takeawayType.optional() }),
  },
});

const router = express.Router();
router.use('/item', itemRouter);
router.use('/order', orderRouter);

module.exports = router;
