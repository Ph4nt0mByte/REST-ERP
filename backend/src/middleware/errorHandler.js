'use strict';

const ApiError = require('../utils/ApiError');
const config = require('../config');

// Map common Postgres error codes to friendly HTTP responses.
function mapPgError(err) {
  switch (err.code) {
    case '23505': // unique_violation
      return new ApiError(409, 'That record already exists', { constraint: err.constraint });
    case '23503': // foreign_key_violation
      return new ApiError(409, 'Referenced record does not exist or is still in use', {
        constraint: err.constraint,
      });
    case '23502': // not_null_violation
      return new ApiError(400, `Missing required field: ${err.column}`);
    case '23514': // check_violation
      return new ApiError(400, 'A value failed a validation rule', { constraint: err.constraint });
    case '22P02': // invalid_text_representation (bad uuid / enum)
      return new ApiError(400, 'Invalid value for one of the fields');
    case '42501': // insufficient_privilege (often an RLS denial)
      return new ApiError(403, 'Not permitted for this restaurant');
    default:
      return null;
  }
}

// eslint-disable-next-line no-unused-vars
module.exports = function errorHandler(err, req, res, next) {
  let error = err;

  if (!(error instanceof ApiError)) {
    const mapped = error && error.code ? mapPgError(error) : null;
    if (mapped) {
      error = mapped;
    } else {
      // Raised by PL/pgSQL functions (RAISE EXCEPTION) show up here too.
      const isPlpgsql = error && error.code === 'P0001';
      error = new ApiError(
        isPlpgsql ? 400 : 500,
        isPlpgsql ? error.message : 'Internal server error'
      );
      if (!isPlpgsql) {
        // eslint-disable-next-line no-console
        console.error('[error]', err);
      }
    }
  }

  const payload = { error: error.message };
  if (error.details) payload.details = error.details;
  if (!config.isProd && err.stack && error.statusCode >= 500) payload.stack = err.stack;

  res.status(error.statusCode || 500).json(payload);
};
