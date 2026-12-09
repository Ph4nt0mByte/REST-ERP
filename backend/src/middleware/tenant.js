'use strict';

const db = require('../db');
const ApiError = require('../utils/ApiError');

/**
 * Resolve the active restaurant (tenant) for the request and confirm the
 * authenticated user is a member of it.
 *
 * The restaurant id comes from the `X-Restaurant-Id` header (the frontend
 * sets it after the user picks a restaurant). On success it attaches:
 *   req.restaurantId - the tenant uuid
 *   req.role         - the user's role in that restaurant
 *   req.tenant(fn)   - helper to run queries with RLS tenant context
 *
 * Must run after `authenticate`.
 */
module.exports = async function tenant(req, _res, next) {
  try {
    if (!req.user) return next(ApiError.unauthorized());

    const restaurantId =
      req.headers['x-restaurant-id'] || req.query.restaurant_id || req.body?.restaurant_id;

    if (!restaurantId) {
      return next(ApiError.badRequest('Missing restaurant context (X-Restaurant-Id header)'));
    }

    const { rows } = await db.query(
      `SELECT ru.role
         FROM restaurant_users ru
         JOIN restaurants r ON r.id = ru.restaurant_id
        WHERE ru.restaurant_id = $1 AND ru.user_id = $2 AND r.is_active = true`,
      [restaurantId, req.user.id]
    );

    if (rows.length === 0) {
      return next(ApiError.forbidden('You do not have access to this restaurant'));
    }

    req.restaurantId = restaurantId;
    req.role = rows[0].role;
    req.tenant = (fn) => db.withTenant(restaurantId, fn);
    return next();
  } catch (err) {
    return next(err);
  }
};
