'use strict';

/**
 * One-time data migration: `menu_items.takeaway_price` changed meaning from an
 * ABSOLUTE takeaway price to a takeaway ADD-ON (added on top of the dine-in
 * price). Rows that were stored the old way (takeaway_price greater than price)
 * are converted to the add-on by subtracting the price.
 *
 *   node src/db/migrate-takeaway-addon.js
 *
 * Idempotent in practice: once converted, takeaway_price < price, so a second
 * run leaves it untouched.
 */

const db = require('./index');

async function main() {
  const restaurants = await db.query('SELECT id, name FROM restaurants ORDER BY created_at');
  let changed = 0;

  for (const r of restaurants.rows) {
    const rows = await db.withTenant(r.id, (c) =>
      c
        .query(
          `UPDATE menu_items
              SET takeaway_price = takeaway_price - price
            WHERE takeaway_price IS NOT NULL
              AND takeaway_price > price
          RETURNING name, price, takeaway_price`
        )
        .then((res) => res.rows)
    );
    for (const row of rows) {
      process.stdout.write(
        `  • ${r.name}: ${row.name} → add-on ${row.takeaway_price} (sells ${Number(row.price) + Number(row.takeaway_price)})\n`
      );
      changed += 1;
    }
  }

  process.stdout.write(
    changed ? `\nConverted ${changed} item(s) to takeaway add-on.\n` : `\nNothing to convert.\n`
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error('Migration failed:', err.message);
    process.exit(1);
  });
