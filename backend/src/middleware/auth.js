'use strict';

const { verifyToken } = require('../utils/jwt');
const ApiError = require('../utils/ApiError');

/**
 * Require a valid bearer token. Attaches `req.user = { id, full_name }`.
 * The tenant (restaurant) context is resolved separately by `tenant`.
 */
module.exports = function authenticate(req, _res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    return next(ApiError.unauthorized('Missing or malformed Authorization header'));
  }

  try {
    const payload = verifyToken(token);
    req.user = { id: payload.sub, full_name: payload.name };
    return next();
  } catch (_) {
    return next(ApiError.unauthorized('Invalid or expired token'));
  }
};
