'use strict';

const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const authorize = require('../../middleware/authorize');
const ctrl = require('./stockCounts.controller');
const { z, idParam } = require('../../utils/schemas');

const router = express.Router();
const writeRoles = authorize('owner', 'manager', 'storekeeper');

const createSchema = z.object({
  count_date: z.coerce.date().optional(),
  note: z.string().max(400).optional(),
});

const linesSchema = z.object({
  lines: z
    .array(
      z.object({
        stock_item_id: z.string().uuid(),
        counted_qty: z.coerce.number().min(0),
      })
    )
    .min(1),
});

router.get('/', asyncHandler(ctrl.list));
router.get('/:id', validate({ params: idParam }), asyncHandler(ctrl.getOne));
router.post('/', writeRoles, validate({ body: createSchema }), asyncHandler(ctrl.create));
router.put(
  '/:id/lines',
  writeRoles,
  validate({ params: idParam, body: linesSchema }),
  asyncHandler(ctrl.setLines)
);
router.post('/:id/post', writeRoles, validate({ params: idParam }), asyncHandler(ctrl.post));
router.delete('/:id', writeRoles, validate({ params: idParam }), asyncHandler(ctrl.remove));

module.exports = router;
