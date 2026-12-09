'use strict';

const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const authorize = require('../../middleware/authorize');
const ctrl = require('./purchases.controller');
const { z, idParam, pagination, unitCode, positive, nonNegative } = require('../../utils/schemas');

const router = express.Router();
const writeRoles = authorize('owner', 'manager', 'storekeeper');

const lineSchema = z.object({
  stock_item_id: z.string().uuid(),
  qty: positive,
  unit_code: unitCode,
  unit_price: nonNegative,
});

const createSchema = z.object({
  supplier_id: z.string().uuid().nullable().optional(),
  purchase_date: z.coerce.date().optional(),
  invoice_no: z.string().max(80).nullable().optional(),
  payment_method_id: z.string().uuid().nullable().optional(),
  lines: z.array(lineSchema).optional(),
});

const updateSchema = z.object({
  supplier_id: z.string().uuid().nullable().optional(),
  purchase_date: z.coerce.date().optional(),
  invoice_no: z.string().max(80).nullable().optional(),
  payment_method_id: z.string().uuid().nullable().optional(),
});

const listQuery = pagination.extend({
  supplier_id: z.string().uuid().optional(),
  is_posted: z.coerce.boolean().optional(),
});

router.get('/', validate({ query: listQuery }), asyncHandler(ctrl.list));
router.get('/:id', validate({ params: idParam }), asyncHandler(ctrl.getOne));
router.post('/', writeRoles, validate({ body: createSchema }), asyncHandler(ctrl.create));
router.patch('/:id', writeRoles, validate({ params: idParam, body: updateSchema }), asyncHandler(ctrl.update));
router.put(
  '/:id/lines',
  writeRoles,
  validate({ params: idParam, body: z.object({ lines: z.array(lineSchema).min(1) }) }),
  asyncHandler(ctrl.setLines)
);
router.post('/:id/post', writeRoles, validate({ params: idParam }), asyncHandler(ctrl.post));
router.delete('/:id', writeRoles, validate({ params: idParam }), asyncHandler(ctrl.remove));

module.exports = router;
