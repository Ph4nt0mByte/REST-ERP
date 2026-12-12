'use strict';

/**
 * Create or promote a platform super-admin (app_users.is_admin). A super-admin
 * creates owners + their restaurants and can see every one.
 *
 *   # promote an existing login (by email or phone):
 *   npm run admin -- owner@demo.test
 *
 *   # create a brand-new admin login (needed on a fresh server):
 *   npm run admin -- admin@yourdomain.com "StrongPass123" --name "Platform Admin"
 *
 *   # also reset the password of an existing user while promoting:
 *   npm run admin -- owner@demo.test "NewPass123"
 *
 *   # demote:
 *   npm run admin -- admin@yourdomain.com --off
 *
 * Run AFTER `npm run migrate` (which adds the is_admin column).
 */

const db = require('./index');
const { hashPassword } = require('../utils/password');

function argValue(args, flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

async function main() {
  const args = process.argv.slice(2);
  const off = args.includes('--off');
  const name = argValue(args, '--name');
  // positional args = anything that isn't a flag or a flag's value.
  const positional = [];
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--off') continue;
    if (a === '--name') { i += 1; continue; }
    positional.push(a);
  }
  const identifier = positional[0];
  const password = positional[1];

  if (!identifier) {
    process.stderr.write(
      'Usage: node src/db/make-admin.js <email-or-phone> [password] [--name "Full Name"] [--off]\n'
    );
    process.exit(1);
  }

  const isEmail = identifier.includes('@');
  const existing = await db.query(
    'SELECT id, full_name, email, phone FROM app_users WHERE email = $1 OR phone = $1',
    [identifier]
  );

  if (off) {
    if (existing.rows.length === 0) {
      process.stderr.write(`No user found for "${identifier}".\n`);
      process.exit(1);
    }
    const { rows } = await db.query(
      'UPDATE app_users SET is_admin = false WHERE id = $1 RETURNING full_name, email, phone',
      [existing.rows[0].id]
    );
    process.stdout.write(`Demoted: ${rows[0].full_name} (${rows[0].email || rows[0].phone})\n`);
    return;
  }

  if (existing.rows.length > 0) {
    // Promote (and optionally reset the password).
    const sets = ['is_admin = true'];
    const params = [existing.rows[0].id];
    if (password) {
      params.push(await hashPassword(password));
      sets.push(`password_hash = $${params.length}`);
    }
    const { rows } = await db.query(
      `UPDATE app_users SET ${sets.join(', ')} WHERE id = $1
       RETURNING full_name, email, phone, is_admin`,
      params
    );
    process.stdout.write(
      `Promoted to admin: ${rows[0].full_name} (${rows[0].email || rows[0].phone})` +
        `${password ? ' — password reset' : ''}\n`
    );
    return;
  }

  // Create a brand-new admin login.
  if (!password) {
    process.stderr.write(
      `No user "${identifier}" exists yet. To create one, give a password:\n` +
        `   npm run admin -- ${identifier} "StrongPass123" --name "Platform Admin"\n`
    );
    process.exit(1);
  }
  const hash = await hashPassword(password);
  const { rows } = await db.query(
    `INSERT INTO app_users (full_name, email, phone, password_hash, is_admin)
     VALUES ($1, $2, $3, $4, true)
     RETURNING id, full_name, email, phone, is_admin`,
    [name || 'Platform Admin', isEmail ? identifier : null, isEmail ? null : identifier, hash]
  );
  process.stdout.write(
    `Created admin: ${rows[0].full_name} (${rows[0].email || rows[0].phone}) — is_admin=true\n`
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    process.stderr.write(`Failed: ${err.message}\n`);
    process.exit(1);
  });
