'use strict';

const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const ctrl = require('./admin.controller');
const { z, idParam } = require('../../utils/schemas');

const router = express.Router();

const createSchema = z.object({
  restaurant: z.object({
    name: z.string().min(1).max(160),
    phone: z.string().max(40).nullable().optional(),
    address: z.string().max(400).nullable().optional(),
    currency: z.string().length(3).optional(),
    timezone: z.string().max(60).optional(),
    vat_percent: z.coerce.number().min(0).max(100).optional(),
    service_charge_percent: z.coerce.number().min(0).max(100).optional(),
  }),
  owner: z
    .object({
      full_name: z.string().min(1).max(120),
      email: z.string().email().optional(),
      phone: z.string().min(3).max(40).optional(),
      password: z.string().min(6).max(200).optional(),
    })
    .refine((o) => o.email || o.phone, {
      message: 'The owner needs an email or a phone',
      path: ['email'],
    }),
});

router.get('/stats', asyncHandler(ctrl.stats));
router.get('/restaurants', asyncHandler(ctrl.listRestaurants));
router.post('/restaurants', validate({ body: createSchema }), asyncHandler(ctrl.createRestaurant));
router.patch(
  '/restaurants/:id',
  validate({ params: idParam, body: z.object({ is_active: z.boolean() }) }),
  asyncHandler(ctrl.setActive)
);
router.post(
  '/users/:userId/reset-password',
  validate({
    params: z.object({ userId: z.string().uuid() }),
    body: z.object({ password: z.string().min(6).max(200) }),
  }),
  asyncHandler(ctrl.resetUserPassword)
);

module.exports = router;
