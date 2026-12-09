'use strict';

const pool = require('./pool');

/**
 * Run a simple query on the shared pool (no tenant context).
 * Use this only for tables that are NOT protected by Row-Level Security:
 * app_users, restaurants, restaurant_users, units.
 */
function query(text, params) {
  return pool.query(text, params);
}

/**
 * Run `fn` inside a transaction that has the tenant context set, so that
 * Row-Level Security limits every statement to the given restaurant.
 *
 * `set_config(..., true)` scopes the setting to the current transaction only,
 * which is safe with a connection pool.
 *
 * @param {string} restaurantId - the tenant uuid
 * @param {(client: import('pg').PoolClient) => Promise<T>} fn
 * @returns {Promise<T>}
 * @template T
 */
async function withTenant(restaurantId, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.restaurant_id', $1, true)", [restaurantId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {
      /* ignore rollback failure */
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Run `fn` inside a plain transaction with no tenant context (for the few
 * operations that touch non-RLS tables transactionally, e.g. owner signup).
 */
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (_) {
      /* ignore */
    }
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, withTenant, withTransaction };
