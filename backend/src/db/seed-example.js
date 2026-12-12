'use strict';

/**
 * Seed EXAMPLE data into an existing restaurant so you can test the system:
 * payment methods, order-type settings, tables, stock (ingredients + drinks +
 * packaging) with opening balances, a small menu with recipes + packaging
 * rules, and a couple of waitresses.
 *
 *   node src/db/seed-example.js <restaurant-id-or-name>
 *   npm run seed:example -- Test
 *
 * Safe to re-run: existing rows (matched by name / label) are left alone and
 * opening stock is only added for items created by this run.
 */

const db = require('./index');

const RSET = "current_setting('app.restaurant_id')::uuid";

async function resolveRestaurant(arg) {
  if (!arg) {
    const { rows } = await db.query('SELECT id, name FROM restaurants ORDER BY created_at');
    throw new Error(
      'Pass a restaurant id or name. Available:\n' +
        rows.map((r) => `   • ${r.name}  (${r.id})`).join('\n')
    );
  }
  const isUuid = /^[0-9a-f-]{36}$/i.test(arg);
  const { rows } = await db.query(
    isUuid ? 'SELECT id, name FROM restaurants WHERE id = $1' : 'SELECT id, name FROM restaurants WHERE name ILIKE $1',
    [arg]
  );
  if (rows.length === 0) throw new Error(`No restaurant matched "${arg}".`);
  if (rows.length > 1) throw new Error(`"${arg}" matched ${rows.length} restaurants — use the id.`);
  return rows[0];
}

async function main() {
  const rest = await resolveRestaurant(process.argv[2]);
  process.stdout.write(`\nSeeding example data into "${rest.name}" (${rest.id})\n`);

  await db.withTenant(rest.id, async (c) => {
    const one = async (sql, params = []) => (await c.query(sql, params)).rows[0];

    // Insert a stock item (idempotent by name). Adds opening stock + avg cost
    // ONLY when the item is created by this run, so re-running won't inflate it.
    async function stockItem(name, kind, unit, min, openQty, cost, categoryId = null) {
      const created = await one(
        `INSERT INTO stock_items (restaurant_id, category_id, name, kind, unit_code, min_qty)
         VALUES (${RSET}, $1, $2, $3, $4, $5)
         ON CONFLICT (restaurant_id, name) DO NOTHING
         RETURNING id`,
        [categoryId, name, kind, unit, min]
      );
      if (created) {
        await c.query(
          `INSERT INTO stock_movements (restaurant_id, stock_item_id, movement, qty, unit_cost, reason)
           VALUES (${RSET}, $1, 'opening', $2, $3, 'Example opening stock')`,
          [created.id, openQty, cost]
        );
        await c.query('UPDATE stock_items SET avg_unit_cost = $2 WHERE id = $1', [created.id, cost]);
        return created.id;
      }
      const found = await one('SELECT id FROM stock_items WHERE name = $1', [name]);
      return found.id;
    }

    async function category(table, name, extra = '') {
      const created = await one(
        `INSERT INTO ${table} (restaurant_id, name${extra ? ', sort_order' : ''})
         VALUES (${RSET}, $1${extra ? ', $2' : ''})
         ON CONFLICT (restaurant_id, name) DO NOTHING RETURNING id`,
        extra ? [name, extra] : [name]
      );
      if (created) return created.id;
      return (await one(`SELECT id FROM ${table} WHERE name = $1`, [name])).id;
    }

    async function menuItem(name, price, takeawayAddon, categoryId) {
      const created = await one(
        `INSERT INTO menu_items (restaurant_id, category_id, name, price, takeaway_price)
         VALUES (${RSET}, $1, $2, $3, $4)
         ON CONFLICT (restaurant_id, name) DO NOTHING RETURNING id`,
        [categoryId, name, price, takeawayAddon]
      );
      if (created) return created.id;
      return (await one('SELECT id FROM menu_items WHERE name = $1', [name])).id;
    }

    async function recipe(menuItemId, lines) {
      for (const [stockItemId, qty, unit, waste] of lines) {
        await c.query(
          `INSERT INTO recipe_lines (restaurant_id, menu_item_id, stock_item_id, qty, unit_code, waste_percent)
           VALUES (${RSET}, $1, $2, $3, $4, $5)
           ON CONFLICT (menu_item_id, stock_item_id) DO NOTHING`,
          [menuItemId, stockItemId, qty, unit, waste]
        );
      }
    }

    // ---- payment methods ----
    await c.query(
      `INSERT INTO payment_methods (restaurant_id, name, is_cash) VALUES
         (${RSET}, 'Cash', true), (${RSET}, 'Telebirr', false), (${RSET}, 'CBE Birr', false)
       ON CONFLICT (restaurant_id, name) DO NOTHING`
    );

    // ---- order-type settings ----
    await c.query(
      `INSERT INTO order_type_settings (restaurant_id, order_type, is_enabled, extra_fee) VALUES
         (${RSET}, 'dine_in', true, 0), (${RSET}, 'takeaway', true, 20), (${RSET}, 'delivery', true, 30)
       ON CONFLICT (restaurant_id, order_type) DO NOTHING`
    );

    // ---- tables ----
    await c.query(
      `INSERT INTO dining_tables (restaurant_id, label) VALUES
         (${RSET}, 'T1'), (${RSET}, 'T2'), (${RSET}, 'T3'), (${RSET}, 'T4')
       ON CONFLICT (restaurant_id, label) DO NOTHING`
    );

    // ---- categories ----
    const meatCat = await category('stock_categories', 'Meat');
    const vegCat = await category('stock_categories', 'Vegetables');
    const packCat = await category('stock_categories', 'Packaging');
    const drinkCat = await category('stock_categories', 'Drinks');
    const burgers = await category('menu_categories', 'Burgers', 1);
    const drinksMenu = await category('menu_categories', 'Drinks', 2);

    // ---- stock items  (name, kind, unit, min, openingQty, unitCost, category) ----
    const patty = await stockItem('Beef Patty', 'ingredient', 'pcs', 20, 100, 25, meatCat);
    const chicken = await stockItem('Chicken Fillet', 'ingredient', 'pcs', 20, 80, 30, meatCat);
    const bun = await stockItem('Burger Bun', 'ingredient', 'pcs', 20, 120, 8);
    const cheese = await stockItem('Cheese', 'ingredient', 'kg', 1, 5, 400);
    const lettuce = await stockItem('Lettuce', 'ingredient', 'kg', 1, 4, 120, vegCat);
    const tomato = await stockItem('Tomato', 'ingredient', 'kg', 1, 6, 80, vegCat);
    const cola = await stockItem('Cola Can', 'drink', 'pcs', 24, 120, 18, drinkCat);
    const water = await stockItem('Water Bottle', 'drink', 'pcs', 24, 120, 10, drinkCat);
    const box = await stockItem('Burger Box', 'packaging', 'pcs', 50, 200, 3, packCat);
    const bag = await stockItem('Carry Bag', 'packaging', 'pcs', 50, 200, 1.5, packCat);

    // ---- menu + recipes ----
    const cheeseburger = await menuItem('Cheeseburger', 250, 10, burgers);
    await recipe(cheeseburger, [
      [patty, 1, 'pcs', 0],
      [bun, 1, 'pcs', 0],
      [cheese, 20, 'g', 5],
      [lettuce, 15, 'g', 10],
      [tomato, 20, 'g', 10],
    ]);

    const chickenSandwich = await menuItem('Chicken Sandwich', 230, 10, burgers);
    await recipe(chickenSandwich, [
      [chicken, 1, 'pcs', 0],
      [bun, 1, 'pcs', 0],
      [lettuce, 15, 'g', 10],
    ]);

    const colaItem = await menuItem('Cola', 60, 0, drinksMenu);
    await recipe(colaItem, [[cola, 1, 'pcs', 0]]);

    const waterItem = await menuItem('Water', 30, 0, drinksMenu);
    await recipe(waterItem, [[water, 1, 'pcs', 0]]);

    // ---- packaging rules: takeaway burgers -> 1 box; every takeaway order -> 1 bag ----
    for (const mid of [cheeseburger, chickenSandwich]) {
      await c.query(
        `INSERT INTO packaging_rules_item (restaurant_id, menu_item_id, order_type, stock_item_id, qty)
         VALUES (${RSET}, $1, 'takeaway', $2, 1)
         ON CONFLICT (menu_item_id, order_type, stock_item_id) DO NOTHING`,
        [mid, box]
      );
    }
    await c.query(
      `INSERT INTO packaging_rules_order (restaurant_id, order_type, stock_item_id, qty)
       VALUES (${RSET}, 'takeaway', $1, 1)
       ON CONFLICT (restaurant_id, order_type, stock_item_id) DO NOTHING`,
      [bag]
    );

    // ---- waitresses ----
    for (const name of ['Marta Alemu', 'Hana Girma']) {
      const exists = await one('SELECT id FROM staff WHERE full_name = $1', [name]);
      if (!exists) {
        await c.query(
          `INSERT INTO staff (restaurant_id, full_name, position, monthly_salary, pay_day)
           VALUES (${RSET}, $1, 'Waiter', 6000, 30)`,
          [name]
        );
      }
    }
  });

  process.stdout.write('Example data seeded. Refresh the app to see the menu, stock and waitresses.\n');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    process.stderr.write(`\nSeed failed: ${err.message}\n`);
    process.exit(1);
  });
