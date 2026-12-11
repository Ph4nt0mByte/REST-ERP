'use strict';

/**
 * Add simple, realistic recipes (ingredients + amounts) to common menu items
 * that don't have one yet — e.g. French Fries, Pizza, Veg Pizza.
 *
 *   node src/db/seed-recipes.js
 *
 * Safe to run more than once:
 *   - a menu item that already has any recipe line is left untouched;
 *   - an ingredient that already exists is reused (never duplicated);
 *   - opening stock + an average cost are set only for ingredients this script
 *     creates, so recipe costs and food-cost % show up right away.
 *
 * Runs per restaurant under the same Row-Level-Security path the API uses.
 */

const db = require('./index');

const RSET = "current_setting('app.restaurant_id')::uuid";

// Ingredient catalogue: how it's stored, a rough cost per stored unit, and an
// opening quantity so the item isn't immediately "low stock".
const INGREDIENTS = {
  'Potato':            { unit: 'kg',  cost: 40,  opening: 50,  min: 10 },
  'Cooking Oil':       { unit: 'l',   cost: 120, opening: 20,  min: 5 },
  'Salt':              { unit: 'kg',  cost: 20,  opening: 10,  min: 2 },
  'Pizza Dough':       { unit: 'pcs', cost: 15,  opening: 100, min: 20 },
  'Tomato Sauce':      { unit: 'l',   cost: 150, opening: 10,  min: 2 },
  'Mozzarella Cheese': { unit: 'kg',  cost: 450, opening: 10,  min: 2 },
  'Bell Pepper':       { unit: 'kg',  cost: 60,  opening: 10,  min: 2 },
  'Onion':             { unit: 'kg',  cost: 35,  opening: 20,  min: 3 },
  'Mushroom':          { unit: 'kg',  cost: 180, opening: 5,   min: 1 },
};

// Recipes: [ingredient name, amount, unit used in this dish].
const RECIPES = {
  fries: {
    label: 'French Fries',
    lines: [['Potato', 200, 'g'], ['Cooking Oil', 30, 'ml'], ['Salt', 2, 'g']],
  },
  pizza: {
    label: 'Pizza',
    lines: [['Pizza Dough', 1, 'pcs'], ['Tomato Sauce', 80, 'ml'], ['Mozzarella Cheese', 100, 'g']],
  },
  vegPizza: {
    label: 'Veg Pizza',
    lines: [
      ['Pizza Dough', 1, 'pcs'],
      ['Tomato Sauce', 80, 'ml'],
      ['Mozzarella Cheese', 80, 'g'],
      ['Bell Pepper', 40, 'g'],
      ['Onion', 30, 'g'],
      ['Mushroom', 40, 'g'],
    ],
  },
};

function matchRecipe(name) {
  const n = String(name).toLowerCase();
  if (n.includes('fries') || n.includes('chips')) return RECIPES.fries;
  if (n.includes('pizza') && (n.includes('veg') || n.includes('vegi'))) return RECIPES.vegPizza;
  if (n.includes('pizza')) return RECIPES.pizza;
  return null;
}

async function ensureIngredient(c, name) {
  const spec = INGREDIENTS[name];
  if (!spec) throw new Error(`No catalogue entry for ingredient "${name}"`);

  const found = await c.query(
    `SELECT id FROM stock_items WHERE restaurant_id = ${RSET} AND name = $1`,
    [name]
  );
  if (found.rows.length) return found.rows[0].id;

  const ins = await c.query(
    `INSERT INTO stock_items (restaurant_id, name, kind, unit_code, min_qty)
     VALUES (${RSET}, $1, 'ingredient', $2, $3) RETURNING id`,
    [name, spec.unit, spec.min]
  );
  const id = ins.rows[0].id;

  // Opening balance through the ledger (keeps current_qty correct via trigger),
  // then set the average cost directly so food cost is meaningful before any
  // real purchase is posted.
  await c.query(
    `INSERT INTO stock_movements (restaurant_id, stock_item_id, movement, qty, unit_cost, reason)
     VALUES (${RSET}, $1, 'opening', $2, $3, 'Seed opening stock')`,
    [id, spec.opening, spec.cost]
  );
  await c.query(`UPDATE stock_items SET avg_unit_cost = $2 WHERE id = $1`, [id, spec.cost]);
  return id;
}

async function seedRestaurant(restaurant) {
  return db.withTenant(restaurant.id, async (c) => {
    const items = await c.query(
      `SELECT id, name FROM menu_items WHERE restaurant_id = ${RSET}`
    );

    const done = [];
    for (const item of items.rows) {
      const recipe = matchRecipe(item.name);
      if (!recipe) continue;

      const cnt = await c.query(
        `SELECT count(*)::int AS n FROM recipe_lines WHERE menu_item_id = $1`,
        [item.id]
      );
      if (cnt.rows[0].n > 0) continue; // already has a recipe — leave it alone

      for (const [ingName, qty, unit] of recipe.lines) {
        const stockItemId = await ensureIngredient(c, ingName);
        await c.query(
          `INSERT INTO recipe_lines (restaurant_id, menu_item_id, stock_item_id, qty, unit_code)
           VALUES (${RSET}, $1, $2, $3, $4)
           ON CONFLICT (menu_item_id, stock_item_id) DO NOTHING`,
          [item.id, stockItemId, qty, unit]
        );
      }
      done.push(`${item.name} → ${recipe.lines.length} ingredients`);
    }
    return done;
  });
}

async function main() {
  const restaurants = await db.query('SELECT id, name FROM restaurants ORDER BY created_at');

  let total = 0;
  for (const r of restaurants.rows) {
    const done = await seedRestaurant(r);
    if (done.length) {
      process.stdout.write(`\n${r.name} (${r.id}):\n`);
      for (const line of done) process.stdout.write(`  • ${line}\n`);
      total += done.length;
    }
  }

  process.stdout.write(
    total
      ? `\nDone. Added recipes to ${total} menu item(s).\n`
      : `\nNothing to do — no matching menu items without a recipe were found.\n`
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error('Recipe seed failed:', err.message);
    process.exit(1);
  });
