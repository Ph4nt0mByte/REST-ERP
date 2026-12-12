'use strict';

const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const validate = require('../../middleware/validate');
const authenticate = require('../../middleware/auth');
const ctrl = require('./auth.controller');
const { z } = require('../../utils/schemas');

const router = express.Router();

const signupSchema = z.object({
  full_name: z.string().min(1).max(120),
  email: z.string().email().optional(),
  phone: z.string().min(3).max(40).optional(),
  password: z.string().min(6).max(200),
  restaurant: z.object({
    name: z.string().min(1).max(160),
    phone: z.string().max(40).optional(),
    address: z.string().max(400).optional(),
    currency: z.string().length(3).optional(),
    timezone: z.string().max(60).optional(),
    vat_percent: z.coerce.number().min(0).max(100).optional(),
    service_charge_percent: z.coerce.number().min(0).max(100).optional(),
  }),
}).refine((d) => d.email || d.phone, {
  message: 'Either email or phone is required',
  path: ['email'],
});

const loginSchema = z.object({
  identifier: z.string().min(3), // email or phone
  password: z.string().min(1),
});

router.post('/signup', validate({ body: signupSchema }), asyncHandler(ctrl.signup));
router.post('/login', validate({ body: loginSchema }), asyncHandler(ctrl.login));
router.get('/me', authenticate, asyncHandler(ctrl.me));

const changePasswordSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(6).max(200),
});
router.post(
  '/change-password',
  authenticate,
  validate({ body: changePasswordSchema }),
  asyncHandler(ctrl.changePassword)
);

module.exports = router;
