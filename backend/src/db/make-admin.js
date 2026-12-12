'use strict';

/**
 * Promote an existing login to platform super-admin (app_users.is_admin).
 * A super-admin creates owners + their restaurants and can see every one.
 *
 *   node src/db/make-admin.js <email-or-phone>
 *   npm run admin -- owner@demo.test
 *
 * Pass --off to demote instead.
 */

const db = require('./index');

async function main() {
  const args = process.argv.slice(2);
  const off = args.includes('--off');
  const identifier = args.find((a) => !a.startsWith('--'));
  if (!identifier) {
    process.stderr.write('Usage: node src/db/make-admin.js <email-or-phone> [--off]\n');
    process.exit(1);
  }

  const { rows } = await db.query(
    `UPDATE app_users SET is_admin = $2
      WHERE email = $1 OR phone = $1
      RETURNING id, full_name, email, phone, is_admin`,
    [identifier, !off]
  );
  if (rows.length === 0) {
    process.stderr.write(`No user found for "${identifier}".\n`);
    process.exit(1);
  }
  process.stdout.write(
    `${off ? 'Demoted' : 'Promoted'}: ${rows[0].full_name} (${rows[0].email || rows[0].phone}) — is_admin=${rows[0].is_admin}\n`
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    process.stderr.write(`Failed: ${err.message}\n`);
    process.exit(1);
  });
