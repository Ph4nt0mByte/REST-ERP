'use strict';

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');

const config = require('./config');
const routes = require('./routes');
const errorHandler = require('./middleware/errorHandler');
const ApiError = require('./utils/ApiError');

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet());

// CORS: allow the configured origins. In development also allow any
// localhost / 127.0.0.1 origin (any port), since the dev server may be opened
// on either host — this prevents spurious "Network Error" responses.
const corsOrigin = (origin, callback) => {
  if (!origin) return callback(null, true); // same-origin / curl / server-to-server
  if (config.corsOrigins.includes(origin)) return callback(null, true);
  if (!config.isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    return callback(null, true);
  }
  return callback(null, false);
};
app.use(
  cors({
    origin: corsOrigin,
    credentials: true,
  })
);

// For webhook signature verification, we need the raw body.
// GitHub webhook uses JSON, but we need to verify the signature before parsing.
app.use('/api/webhook', express.json({ 
  verify: (req, res, buf) => {
    // Store raw body for signature verification
    req.rawBody = buf.toString('utf8');
  }
}));

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));

if (!config.isProd) {
  app.use(morgan('dev'));
}

// Basic rate limiting on the API surface.
app.use(
  '/api',
  rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
  })
);

// Health check (no auth).
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

app.use('/api', routes);

// 404 for anything else.
app.use((req, _res, next) => {
  next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`));
});

app.use(errorHandler);

module.exports = app;
