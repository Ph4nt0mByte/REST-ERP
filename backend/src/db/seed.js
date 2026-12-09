'use strict';

/**
 * Seed a demo restaurant so the API (and later the frontend) has something to
 * work with. Safe to run once on an empty database.
 *
 *   node src/db/seed.js
 *
 * Login after seeding:  identifier = owner@demo.test   password = password123
 *
 * Uses the application role (DATABASE_URL), so it exercises the same RLS path
 * the API uses.
 */

const db = require('./index');
const { hashPassword } = require('../utils/password');

const RSET = "current_setting('app.restaurant_id')::uuid";

async function main() {
  const email = 'owner@demo.test';

  const existing = await db.query('SELECT id FROM app_users WHERE email = $1', [email]);
  if (existing.rows.length > 0) {
    process.stdout.write('Demo owner already exists; nothing to seed.\n');
    return;
  }

  // 1) owner + restaurant + membership (non-RLS tables)
  const restaurant = await db.withTransaction(async (c) => {
    const password_hash = await hashPassword('password123');
    const u = await c.query(
      `INSERT INTO app_users (full_name, email, phone, password_hash)
       VALUES ('Demo Owner', $1, '+251900000000', $2) RETURNING id`,
      [email, password_hash]
    );
    const r = await c.query(
      `INSERT INTO restaurants (name, phone, address, vat_percent, service_charge_percent)
       VALUES ('Carmel Kitchen (Demo)', '+251911111111', 'Addis Ababa', 15, 10)
       RETURNING id, name`
    );
    await c.query(
      `INSERT INTO restaurant_users (restaurant_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [r.rows[0].id, u.rows[0].id]
    );
    return r.rows[0];
  });

  // 2) tenant data (RLS context)
  await db.withTenant(restaurant.id, async (c) => {
    const insert = async (sql, params = []) => (await c.query(sql, params)).rows[0];

    // payment methods
    await c.query(
      `INSERT INTO payment_methods (restaurant_id, name, is_cash) VALUES
         (${RSET}, 'Cash', true),
         (${RSET}, 'Telebirr', false),
         (${RSET}, 'CBE Birr', false)`
    );

    // order-type settings (takeaway fee of 20)
    await c.query(
      `INSERT INTO order_type_settings (restaurant_id, order_type, is_enabled, extra_fee) VALUES
         (${RSET}, 'dine_in', true, 0),
         (${RSET}, 'takeaway', true, 20),
         (${RSET}, 'delivery', true, 30)`
    );

    // dining tables
    await c.query(
      `INSERT INTO dining_tables (restaurant_id, label) VALUES
         (${RSET}, 'T1'), (${RSET}, 'T2'), (${RSET}, 'T3')`
    );

    // stock categories
    const meatCat = await insert(
      `INSERT INTO stock_categories (restaurant_id, name) VALUES (${RSET}, 'Meat') RETURNING id`
    );
    const packCat = await insert(
      `INSERT INTO stock_categories (restaurant_id, name) VALUES (${RSET}, 'Packaging') RETURNING id`
    );

    // stock items
    const patty = await insert(
      `INSERT INTO stock_items (restaurant_id, category_id, name, kind, unit_code, min_qty)
       VALUES (${RSET}, $1, 'Beef Patty', 'ingredient', 'pcs', 20) RETURNING id`,
      [meatCat.id]
    );
    const bun = await insert(
      `INSERT INTO stock_items (restaurant_id, name, kind, unit_code, min_qty)
       VALUES (${RSET}, 'Burger Bun', 'ingredient', 'pcs', 20) RETURNING id`
    );
    const cheese = await insert(
      `INSERT INTO stock_items (restaurant_id, name, kind, unit_code, min_qty)
       VALUES (${RSET}, 'Cheese', 'ingredient', 'kg', 1) RETURNING id`
    );
    const box = await insert(
      `INSERT INTO stock_items (restaurant_id, category_id, name, kind, unit_code, min_qty)
       VALUES (${RSET}, $1, 'Burger Box', 'packaging', 'pcs', 50) RETURNING id`,
      [packCat.id]
    );
    const bag = await insert(
      `INSERT INTO stock_items (restaurant_id, category_id, name, kind, unit_code, min_qty)
       VALUES (${RSET}, $1, 'Carry Bag', 'packaging', 'pcs', 50) RETURNING id`,
      [packCat.id]
    );

    // opening stock via the ledger (so avg_unit_cost is set too)
    const opening = [
      [patty.id, 100, 25],
      [bun.id, 100, 8],
      [cheese.id, 5, 400],
      [box.id, 200, 3],
      [bag.id, 200, 1.5],
    ];
    for (const [itemId, qty, cost] of opening) {
      await c.query(
        `INSERT INTO stock_movements (restaurant_id, stock_item_id, movement, qty, unit_cost, reason)
         VALUES (${RSET}, $1, 'opening', $2, $3, 'Seed opening stock')`,
        [itemId, qty, cost]
      );
      // The ledger trigger maintains current_qty, but avg_unit_cost is only
      // updated by post_purchase. For opening balances, set it directly so
      // food/packaging costs are meaningful before the first purchase.
      await c.query(`UPDATE stock_items SET avg_unit_cost = $2 WHERE id = $1`, [itemId, cost]);
    }

    // menu
    const burgersCat = await insert(
      `INSERT INTO menu_categories (restaurant_id, name, sort_order) VALUES (${RSET}, 'Burgers', 1) RETURNING id`
    );
    const cheeseburger = await insert(
      `INSERT INTO menu_items (restaurant_id, category_id, name, price, takeaway_price)
       VALUES (${RSET}, $1, 'Cheeseburger', 250, 260) RETURNING id`,
      [burgersCat.id]
    );

    // recipe for the cheeseburger
    const recipe = [
      [patty.id, 1, 'pcs', 0],
      [bun.id, 1, 'pcs', 0],
      [cheese.id, 20, 'g', 5],
    ];
    for (const [itemId, qty, unit, waste] of recipe) {
      await c.query(
        `INSERT INTO recipe_lines (restaurant_id, menu_item_id, stock_item_id, qty, unit_code, waste_percent)
         VALUES (${RSET}, $1, $2, $3, $4, $5)`,
        [cheeseburger.id, itemId, qty, unit, waste]
      );
    }

    // packaging rules: takeaway cheeseburger -> 1 box; every takeaway order -> 1 bag
    await c.query(
      `INSERT INTO packaging_rules_item (restaurant_id, menu_item_id, order_type, stock_item_id, qty)
       VALUES (${RSET}, $1, 'takeaway', $2, 1)`,
      [cheeseburger.id, box.id]
    );
    await c.query(
      `INSERT INTO packaging_rules_order (restaurant_id, order_type, stock_item_id, qty)
       VALUES (${RSET}, 'takeaway', $1, 1)`,
      [bag.id]
    );

    // a couple of staff
    await c.query(
      `INSERT INTO staff (restaurant_id, full_name, position, monthly_salary, pay_day) VALUES
         (${RSET}, 'Abebe Kebede', 'Waiter', 6000, 30),
         (${RSET}, 'Sara Tadesse', 'Chef', 12000, 30)`
    );
  });

  process.stdout.write(
    `\nSeed complete.\n` +
      `  Restaurant: ${restaurant.name} (${restaurant.id})\n` +
      `  Login:      owner@demo.test / password123\n` +
      `  Send header 'X-Restaurant-Id: ${restaurant.id}' with API calls.\n`
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error('Seed failed:', err.message);
    process.exit(1);
  });
