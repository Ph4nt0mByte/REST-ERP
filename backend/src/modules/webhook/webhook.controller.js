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
    console.error('[Webhook] No signature provided');
    return false;
  }

  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(payload, 'utf8');
  const expectedSignature = `sha256=${hmac.digest('hex')}`;

  console.log('[Webhook] Signature verification:');
  console.log('  Received:', signature);
  console.log('  Expected:', expectedSignature);
  console.log('  Match:', signature === expectedSignature);

  // Use timing-safe comparison to prevent timing attacks
  try {
    return crypto.timingSafeEqual(
      Buffer.from(signature, 'utf8'),
      Buffer.from(expectedSignature, 'utf8')
    );
  } catch (error) {
    console.error('[Webhook] Signature comparison error:', error.message);
    return false;
  }
}

/**
 * Handle GitHub webhook events.
 * POST /api/webhook
 */
exports.handleWebhook = asyncHandler(async (req, res) => {
  const signature = req.headers['x-hub-signature-256'];
  const event = req.headers['x-github-event'];
  const secret = process.env.GITHUB_WEBHOOK_SECRET;

  console.log('[Webhook] Incoming request:');
  console.log('  Event:', event);
  console.log('  Has signature:', !!signature);
  console.log('  Secret configured:', !!secret);
  console.log('  Has rawBody:', !!req.rawBody);
  console.log('  Body keys:', Object.keys(req.body || {}));

  // Verify webhook secret is configured
  if (!secret) {
    console.error('[Webhook] GITHUB_WEBHOOK_SECRET not configured!');
    throw ApiError.internal('GITHUB_WEBHOOK_SECRET not configured');
  }

  // Verify signature
  const payload = req.rawBody || JSON.stringify(req.body);
  console.log('[Webhook] Payload length:', payload.length);
  
  if (!verifyGitHubSignature(payload, signature, secret)) {
    console.error('[Webhook] Signature verification FAILED');
    throw ApiError.unauthorized('Invalid webhook signature');
  }

  console.log('[Webhook] Signature verification SUCCESS');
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

      console.log(`[Webhook] Deploy script path: ${deployScript}`);
      console.log(`[Webhook] Current user: ${process.env.USER}`);
      console.log(`[Webhook] Current working directory: ${process.cwd()}`);

      // Respond immediately so GitHub doesn't timeout
      res.json({
        status: 'ok',
        message: 'Deployment triggered for main branch',
        ref,
        repo,
      });

      // Execute deploy script asynchronously with proper error handling
      // Using spawn instead of exec for better output streaming
      const { spawn } = require('child_process');
      const deployProcess = spawn('bash', [deployScript], {
        cwd: path.resolve(__dirname, '../../../..'),
        env: process.env,
        stdio: 'pipe'
      });

      let deployOutput = '';
      let deployErrors = '';

      deployProcess.stdout.on('data', (data) => {
        const output = data.toString();
        deployOutput += output;
        console.log(`[Webhook] ${output.trim()}`);
      });

      deployProcess.stderr.on('data', (data) => {
        const error = data.toString();
        deployErrors += error;
        console.error(`[Webhook] ${error.trim()}`);
      });

      deployProcess.on('close', (code) => {
        if (code === 0) {
          console.log(`[Webhook] ✅ Deployment completed successfully!`);
          console.log(`[Webhook] Full output:\n${deployOutput}`);
        } else {
          console.error(`[Webhook] ❌ Deployment failed with exit code ${code}`);
          console.error(`[Webhook] Errors:\n${deployErrors}`);
          console.error(`[Webhook] Output:\n${deployOutput}`);
        }
      });

      deployProcess.on('error', (error) => {
        console.error(`[Webhook] Failed to start deployment: ${error.message}`);
      });

      return;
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
