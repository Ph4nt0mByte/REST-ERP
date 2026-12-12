'use strict';

const db = require('../db');
const ApiError = require('../utils/ApiError');

/**
 * Require the authenticated user to be a platform super-admin
 * (app_users.is_admin). Admin routes are NOT tenant-scoped — they act across
 * every restaurant — so this runs after `authenticate` but instead of `tenant`.
 */
module.exports = async function requireAdmin(req, _res, next) {
  try {
    if (!req.user) return next(ApiError.unauthorized());
    const { rows } = await db.query(
      'SELECT is_admin FROM app_users WHERE id = $1 AND is_active = true',
      [req.user.id]
    );
    if (!rows[0] || !rows[0].is_admin) {
      return next(ApiError.forbidden('Admin access required'));
    }
    req.isAdmin = true;
    return next();
  } catch (err) {
    return next(err);
  }
};
