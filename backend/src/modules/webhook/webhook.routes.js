'use strict';

const express = require('express');
const router = express.Router();
const webhookController = require('./webhook.controller');

/**
 * GitHub webhook endpoint
 * POST /api/webhook
 * 
 * This endpoint receives GitHub webhook events and triggers deployment
 * on pushes to the main branch.
 * 
 * Note: This endpoint is NOT protected by authentication middleware
 * because GitHub webhooks need to access it. Security is handled via
 * the X-Hub-Signature-256 header verification.
 */
router.post('/', webhookController.handleWebhook);

module.exports = router;
