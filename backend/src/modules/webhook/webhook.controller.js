'use strict';

const crypto = require('crypto');
const { exec } = require('child_process');
const path = require('path');
const asyncHandler = require('../../utils/asyncHandler');
const ApiError = require('../../utils/ApiError');

/**
 * Verify GitHub webhook signature using HMAC SHA-256.
 */
function verifyGitHubSignature(payload, signature, secret) {
  if (!signature) {
    return false;
  }

  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(payload, 'utf8');
  const expectedSignature = `sha256=${hmac.digest('hex')}`;

  // Use timing-safe comparison to prevent timing attacks
  return crypto.timingSafeEqual(
    Buffer.from(signature, 'utf8'),
    Buffer.from(expectedSignature, 'utf8')
  );
}

/**
 * Handle GitHub webhook events.
 * POST /api/webhook
 */
exports.handleWebhook = asyncHandler(async (req, res) => {
  const signature = req.headers['x-hub-signature-256'];
  const event = req.headers['x-github-event'];
  const secret = process.env.GITHUB_WEBHOOK_SECRET;

  // Verify webhook secret is configured
  if (!secret) {
    throw ApiError.internal('GITHUB_WEBHOOK_SECRET not configured');
  }

  // Verify signature
  const payload = req.rawBody || JSON.stringify(req.body);
  if (!verifyGitHubSignature(payload, signature, secret)) {
    throw ApiError.unauthorized('Invalid webhook signature');
  }

  console.log(`[Webhook] Received event: ${event}`);

  // Handle push events
  if (event === 'push') {
    const ref = req.body.ref;
    const repo = req.body.repository?.full_name || 'unknown';

    console.log(`[Webhook] Push to ${ref} in ${repo}`);

    // Only deploy on pushes to main branch
    if (ref === 'refs/heads/main') {
      console.log('[Webhook] Triggering deployment...');

      // Path to deploy script (assuming it's in the project root)
      const deployScript = path.resolve(__dirname, '../../../..', 'deploy.sh');

      // Execute deploy script asynchronously
      exec(`bash ${deployScript}`, (error, stdout, stderr) => {
        if (error) {
          console.error(`[Webhook] Deployment error: ${error.message}`);
          console.error(`[Webhook] stderr: ${stderr}`);
          return;
        }
        console.log(`[Webhook] Deployment output: ${stdout}`);
        if (stderr) {
          console.error(`[Webhook] Deployment stderr: ${stderr}`);
        }
      });

      return res.json({
        status: 'ok',
        message: 'Deployment triggered for main branch',
        ref,
        repo,
      });
    } else {
      console.log(`[Webhook] Ignoring push to ${ref} (not main)`);
      return res.json({
        status: 'ok',
        message: 'Push received but not on main branch',
        ref,
        repo,
      });
    }
  }

  // For other events, just acknowledge
  res.json({
    status: 'ok',
    message: `Event ${event} received`,
  });
});
