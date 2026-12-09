'use strict';

const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const ctrl = require('./orders.controller');
const {
  z,
  idParam,
  pagination,
  orderType,
  positive,
  money,
} = require('../../utils/schemas');

const router = express.Router();

const itemInput = z.object({
  menu_item_id: z.string().uuid(),
  qty: positive,
  unit_price: money.optional(), // defaults to the menu price at sale time
  note: z.string().max(200).optional(),
});

const createSchema = z.object({
  order_type: orderType.optional(),
  pack_leftovers: z.boolean().optional(),
  business_date: z.coerce.date().optional(),
  table_id: z.string().uuid().nullable().optional(),
  customer_name: z.string().max(160).nullable().optional(),
  customer_phone: z.string().max(40).nullable().optional(),
  delivery_address: z.string().max(400).nullable().optional(),
  waiter_id: z.string().uuid().nullable().optional(),
  discount: money.optional(),
  tip: money.optional(),
  items: z.array(itemInput).optional(),
});

const updateSchema = z.object({
  table_id: z.string().uuid().nullable().optional(),
  customer_name: z.string().max(160).nullable().optional(),
  customer_phone: z.string().max(40).nullable().optional(),
  delivery_address: z.string().max(400).nullable().optional(),
  waiter_id: z.string().uuid().nullable().optional(),
  discount: money.optional(),
  tip: money.optional(),
  pack_leftovers: z.boolean().optional(),
});

const itemUpdate = z.object({
  qty: positive.optional(),
  unit_price: money.optional(),
  note: z.string().max(200).nullable().optional(),
});

const paymentInput = z.object({
  payment_method_id: z.string().uuid(),
  amount: positive,
  reference: z.string().max(120).nullable().optional(),
});

const listQuery = pagination.extend({
  business_date: z.coerce.date().optional(),
  status: z.enum(['open', 'completed', 'cancelled']).optional(),
  order_type: orderType.optional(),
  table_id: z.string().uuid().optional(),
});

const orderParam = z.object({ id: z.string().uuid() });
const itemParam = z.object({ id: z.string().uuid(), itemId: z.string().uuid() });
const paymentParam = z.object({ id: z.string().uuid(), paymentId: z.string().uuid() });

router.get('/', validate({ query: listQuery }), asyncHandler(ctrl.list));
router.get('/:id', validate({ params: idParam }), asyncHandler(ctrl.getOne));
router.post('/', validate({ body: createSchema }), asyncHandler(ctrl.create));
router.patch('/:id', validate({ params: orderParam, body: updateSchema }), asyncHandler(ctrl.update));

router.post('/:id/items', validate({ params: orderParam, body: itemInput }), asyncHandler(ctrl.addItem));
router.patch(
  '/:id/items/:itemId',
  validate({ params: itemParam, body: itemUpdate }),
  asyncHandler(ctrl.updateItem)
);
router.delete('/:id/items/:itemId', validate({ params: itemParam }), asyncHandler(ctrl.removeItem));

router.post('/:id/payments', validate({ params: orderParam, body: paymentInput }), asyncHandler(ctrl.addPayment));
router.delete('/:id/payments/:paymentId', validate({ params: paymentParam }), asyncHandler(ctrl.removePayment));

router.post('/:id/complete', validate({ params: orderParam }), asyncHandler(ctrl.complete));
router.post(
  '/:id/cancel',
  validate({ params: orderParam, body: z.object({ reason: z.string().min(1).max(400) }) }),
  asyncHandler(ctrl.cancel)
);

module.exports = router;
