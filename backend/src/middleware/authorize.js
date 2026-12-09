'use strict';

const ApiError = require('../utils/ApiError');

/**
 * Restrict a route to the given restaurant roles. Must run after `tenant`.
 *
 * Example: authorize('owner', 'manager')
 */
module.exports = function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.role) return next(ApiError.forbidden());
    if (!allowedRoles.includes(req.role)) {
      return next(ApiError.forbidden('Your role is not allowed to perform this action'));
    }
    return next();
  };
};
