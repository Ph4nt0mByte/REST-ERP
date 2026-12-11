#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/home/d3l1v3ry/htdocs/rest-erp"
cd "$APP_DIR"

echo "==> Pulling latest changes from origin/main..."
git pull origin main

echo "==> Updating backend..."
cd "$APP_DIR/backend"
npm install --production
npm run migrate
pm2 restart rest-erp-backend --update-env

echo "==> Rebuilding frontend..."
cd "$APP_DIR/frontend"
npm install
npm run build
chmod -R o+rx "$APP_DIR/frontend/dist"

echo "==> Deployment complete!"
