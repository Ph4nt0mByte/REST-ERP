'use strict';

const { Pool } = require('pg');
const config = require('../config');

/**
 * The application pool. This connection MUST use a non-owner Postgres role
 * (e.g. erp_app) so that Row-Level Security policies are enforced. The schema
 * isolates tenants with `app.restaurant_id`, which we set per transaction.
 */
const pool = new Pool({
  connectionString: config.db.url,
  max: config.db.poolMax,
  idleTimeoutMillis: config.db.idleTimeoutMs,
  connectionTimeoutMillis: config.db.connectionTimeoutMs,
});

pool.on('error', (err) => {
  // Idle client errors should not crash the process.
  // eslint-disable-next-line no-console
  console.error('[pg] idle client error:', err.message);
});

module.exports = pool;
