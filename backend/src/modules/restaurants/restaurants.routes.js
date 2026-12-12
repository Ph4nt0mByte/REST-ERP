'use strict';

const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const authorize = require('../../middleware/authorize');
const ctrl = require('./restaurants.controller');
const { z, userRole, orderType } = require('../../utils/schemas');

const router = express.Router();

const updateSchema = z.object({
  name: z.string().min(1).max(160).optional(),
  phone: z.string().max(40).nullable().optional(),
  address: z.string().max(400).nullable().optional(),
  currency: z.string().length(3).optional(),
  timezone: z.string().max(60).optional(),
  vat_percent: z.coerce.number().min(0).max(100).optional(),
  service_charge_percent: z.coerce.number().min(0).max(100).optional(),
  is_active: z.boolean().optional(),
});

const addMemberSchema = z.object({
  user_id: z.string().uuid().optional(),
  full_name: z.string().min(1).max(120).optional(),
  email: z.string().email().optional(),
  phone: z.string().max(40).optional(),
  password: z.string().min(6).max(200).optional(),
  role: userRole,
});

const roleSchema = z.object({ role: userRole });

const otSettingSchema = z.object({
  is_enabled: z.boolean().optional(),
  extra_fee: z.coerce.number().min(0).optional(),
});

router.get('/', asyncHandler(ctrl.get));
router.patch('/', authorize('owner', 'manager'), validate({ body: updateSchema }), asyncHandler(ctrl.update));

router.get('/members', authorize('owner', 'manager'), asyncHandler(ctrl.listMembers));
router.post('/members', authorize('owner', 'manager'), validate({ body: addMemberSchema }), asyncHandler(ctrl.addMember));
router.patch(
  '/members/:userId',
  authorize('owner', 'manager'),
  validate({ params: z.object({ userId: z.string().uuid() }), body: roleSchema }),
  asyncHandler(ctrl.updateMemberRole)
);
router.post(
  '/members/:userId/reset-password',
  authorize('owner', 'manager'),
  validate({
    params: z.object({ userId: z.string().uuid() }),
    body: z.object({ password: z.string().min(6).max(200) }),
  }),
  asyncHandler(ctrl.resetMemberPassword)
);
router.delete(
  '/members/:userId',
  authorize('owner', 'manager'),
  validate({ params: z.object({ userId: z.string().uuid() }) }),
  asyncHandler(ctrl.removeMember)
);

router.get('/order-type-settings', asyncHandler(ctrl.listOrderTypeSettings));
router.put(
  '/order-type-settings/:order_type',
  authorize('owner', 'manager'),
  validate({ params: z.object({ order_type: orderType }), body: otSettingSchema }),
  asyncHandler(ctrl.upsertOrderTypeSetting)
);

module.exports = router;
