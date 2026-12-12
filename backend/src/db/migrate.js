'use strict';

/**
 * Migration runner.
 *
 * Usage:
 *   node src/db/migrate.js            -> run schema.sql (skipped if already applied)
 *   node src/db/migrate.js --roles    -> run schema.sql then roles.sql
 *   node src/db/migrate.js --roles-only  -> only (re)apply roles.sql
 *   node src/db/migrate.js --force    -> apply schema.sql even if present
 *
 * Connects with DATABASE_ADMIN_URL (owner/superuser) because creating the
 * schema, roles and RLS policies needs owner privileges.
 */

const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const config = require('../config');

async function runSqlFile(client, file) {
  const sql = fs.readFileSync(path.join(__dirname, file), 'utf8');
  process.stdout.write(`\n>> applying ${file} ...\n`);
  await client.query(sql);
  process.stdout.write(`   ${file} applied.\n`);
}

async function main() {
  const args = process.argv.slice(2);
  const rolesOnly = args.includes('--roles-only');
  const withRoles = rolesOnly || args.includes('--roles');

  const force = args.includes('--force');

  const client = new Client({ connectionString: config.db.adminUrl });
  await client.connect();
  try {
    if (!rolesOnly) {
      // schema.sql is not idempotent (plain CREATE TYPE/TABLE). Skip it if the
      // schema is already present, so `npm run migrate` is safe to re-run.
      const { rows } = await client.query("SELECT to_regclass('public.restaurants') AS t");
      const alreadyApplied = rows[0].t !== null;
      if (alreadyApplied && !force) {
        process.stdout.write(
          '\n>> schema already present — skipping schema.sql.\n' +
            '   (use --force to apply it anyway, or --roles-only to just (re)apply roles)\n'
        );
      } else {
        await runSqlFile(client, 'schema.sql');
      }
    }
    // roles.sql is idempotent, so it is always safe to (re)apply.
    if (withRoles) {
      await runSqlFile(client, 'roles.sql');
    }

    // Incremental migrations in migrations/ are each written to be idempotent
    // (ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE, guarded constraints), so we
    // always apply them in filename order. This keeps `npm run migrate` (and the
    // deploy script) enough to bring an existing database fully up to date.
    const migrationsDir = path.join(__dirname, 'migrations');
    if (fs.existsSync(migrationsDir)) {
      const files = fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort();
      for (const f of files) {
        await runSqlFile(client, path.join('migrations', f));
      }
    }

    process.stdout.write('\nMigration complete.\n');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('\nMigration failed:', err.message);
  process.exit(1);
});
