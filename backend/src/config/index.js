'use strict';

const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '..', '..', '.env') });

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function int(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

const config = {
  env: process.env.NODE_ENV || 'development',
  isProd: (process.env.NODE_ENV || 'development') === 'production',
  port: int('PORT', 4000),

  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  db: {
    url: required('DATABASE_URL'),
    adminUrl: process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL,
    poolMax: int('PG_POOL_MAX', 10),
    idleTimeoutMs: int('PG_IDLE_TIMEOUT_MS', 30000),
    connectionTimeoutMs: int('PG_CONNECTION_TIMEOUT_MS', 5000),
  },

  jwt: {
    secret: required('JWT_SECRET'),
    expiresIn: process.env.JWT_EXPIRES_IN || '12h',
  },

  bcryptRounds: int('BCRYPT_ROUNDS', 10),

  github: {
    webhookSecret: process.env.GITHUB_WEBHOOK_SECRET || '',
  },
};

module.exports = config;
