# Restaurant ERP — Scenario Test Plan

This is a **hands-on test script**. You play the role of a restaurant and run
real situations end to end. Each scenario has:

- **Goal** – what business situation you're testing
- **Steps** – exactly what to click
- ✅ **Expected** – what you should see (with the actual numbers to check)
- **Proves** – which part of the system this confirms works

Run the scenarios **in order** — later ones use data created by earlier ones.

---

## Before you start

1. Backend running (Terminal 1): `cd "d:/projects/rest ERP/backend" && npm run dev`
   → must show `[server] listening on http://localhost:4000`.
2. Frontend running (Terminal 2): `cd "d:/projects/rest ERP/frontend" && npm run dev`.
3. Open **http://localhost:5173** and log in with **owner@demo.test / password123**.

> If login shows "Network Error" or anything fails to start, see the
> **Troubleshooting** list at the very bottom.

### Know your starting numbers (from the demo seed)
The demo restaurant "Carmel Kitchen (Demo)" starts with:

| Stock item | Qty | Unit | Avg cost |
|---|---|---|---|
| Beef Patty | 100 | pcs | 25 |
| Burger Bun | 100 | pcs | 8 |
| Cheese | 5 | kg | 400 |
| Burger Box (packaging) | 200 | pcs | 3 |
| Carry Bag (packaging) | 200 | pcs | 1.5 |

Menu: **Cheeseburger** — dine-in price **250**, takeaway price **260**.
Its recipe uses **1 patty + 1 bun + 20 g cheese (with 5% waste)** per burger.
Restaurant settings: **VAT 15%**, **dine-in service charge 10%**,
**takeaway fee 20**. (A dine-in order that "packs leftovers to go" also uses the
takeaway packaging and fee — see Scenario 6.)

> The app offers two order types: **Dine-in** and **Takeaway**. (Delivery still
> exists in the database but is intentionally not shown in the UI.)

> ℹ️ **Important about recipes:** The *recipe editor* and *packaging-rule editor*
> don't have screens yet (they're API-only for now). So **only the Cheeseburger
> deducts stock automatically** when sold. Any brand-new menu item you add in
> Scenario 1 will sell fine but won't move stock until a recipe is attached.
> Use the **Cheeseburger** for every stock-deduction scenario.

---

## Scenario 1 — Add a new item to the menu

**Goal:** A new dish is created on the menu.

**Steps:**
1. Sidebar → **Menu**.
2. Click **+ New item**.
3. Name = `French Fries`, Category = (leave blank or "Burgers"), Price = `120`,
   Takeaway price = `130`, leave **Available** checked.
4. Click **Save**.

✅ **Expected:** "French Fries" appears in the menu table with price `ETB 120.00`
and takeaway `ETB 130.00`.

**Proves:** Menu creation + validation + it's immediately on sale.

---

## Scenario 2 — Edit a menu item (price change / make unavailable)

**Goal:** Change a price and temporarily take an item off the menu.

**Steps:**
1. On **Menu**, click **Edit** on French Fries.
2. Change Price to `140`. Save.
3. Edit again, untick **Available**, Save.

✅ **Expected:** Price shows `ETB 140.00`; Available column shows **No**.
Now open **Orders → + New order** — French Fries should **not** appear in the
menu list (because it's unavailable). Re-enable it (Edit → tick Available) so it
comes back.

**Proves:** Menu editing, price history (recorded in DB), and the
"available" flag controlling what can be sold.

---

## Scenario 3 — Dine-in sale (the main flow + taxes)

**Goal:** Sell 2 Cheeseburgers to a table, take cash, close the bill.

**Steps:**
1. Sidebar → **Orders**. At the top is a **Tables** strip: free tables are
   **green (open)**, occupied ones are **red (hold)**. You can click a green
   table to start its order, or a red one to reopen the order holding it.
2. Click **+ New order**. Order type = **Dine-in**, pick a free table (occupied
   tables are disabled in the list).
3. Click **+** next to **Cheeseburger** twice (quantity becomes 2).
4. Click **Create**. The order detail opens.
5. In the payment row: method = **Cash**, amount = `625` (pre-filled with the
   balance), click **Add payment**.
6. Click **Complete order**.
   *(Note: **Complete is disabled until the order is fully paid** — the balance
   must be covered first.)*

✅ **Expected** (the money math):
- Subtotal = **ETB 500.00** (2 × 250)
- Service charge (10% dine-in) = **ETB 50.00**
- VAT (15%) = **ETB 75.00**
- **Total = ETB 625.00**
- After completing: a line shows **Food cost ≈ ETB 82.80**, Packaging **ETB 0.00**
  (dine-in has no packaging).
- Status badge = **completed**.

**Proves:** Order creation, dine-in service charge + VAT, payments, order
completion, and food-cost calculation from the recipe.

---

## Scenario 4 — Confirm stock dropped after the dine-in sale

**Goal:** Selling food should automatically reduce ingredients.

**Steps:**
1. Sidebar → **Stock**.

✅ **Expected** (compared to the starting table):
- Beef Patty **100 → 98** (2 used)
- Burger Bun **100 → 98** (2 used)
- Cheese **5 → ~4.958 kg** (20 g × 2 × 1.05 waste = 42 g)
- Burger Box and Carry Bag **unchanged** (dine-in uses no packaging)

**Proves:** Recipe-based automatic stock deduction + the 5% waste rule.

---

## Scenario 5 — Takeaway sale (takeaway price, fee, and packaging)

**Goal:** Sell 1 Cheeseburger as takeaway and watch packaging get used.

**Steps:**
1. **Orders** → **+ New order**.
2. Order type = **Takeaway**. Enter a customer name, e.g. `Sami`.
3. Click **+** on **Cheeseburger** once.
4. **Create**, then **Complete order**.

✅ **Expected:**
- Line uses the **takeaway price 260** (not 250).
- Extra fee = **ETB 20.00** (takeaway fee)
- VAT = **ETB 39.00** (15% of 260)
- **Total = ETB 319.00**
- Food cost ≈ **ETB 41.40**, Packaging = **ETB 4.50** (1 box @3 + 1 bag @1.5)

Then go to **Stock**:
- Beef Patty **98 → 97**, Burger Bun **98 → 97**, Cheese down ~21 g more
- **Burger Box 200 → 199**, **Carry Bag 200 → 199** ← packaging consumed

**Proves:** Takeaway pricing, the per-order fee, and both kinds of packaging
rules (per-item box + per-order carry bag) deducting from stock.

---

## Scenario 6 — Dine-in with leftovers packed to go

**Goal:** A customer dines in, then wants the leftovers boxed to take home. It
stays a dine-in order (dine-in price + service charge) but also uses the
takeaway packaging and fee.

**Steps:**
1. **Orders** → **+ New order** → type = **Dine-in**, pick a free table, add 1
   Cheeseburger → **Create**. The order detail opens.
2. On the order detail, tick **"Pack leftovers to go (adds takeaway box/bag +
   fee on completion)"**. The total updates live.

✅ **Expected on the open order:**
- Subtotal = **ETB 250.00** (dine-in price, not the takeaway price)
- Extra fee = **ETB 20.00** (takeaway fee now applies)
- Service charge = **ETB 25.00** (10% — still a dine-in order)
- VAT = **ETB 37.50**, **Total = ETB 332.50**

4. Click **Complete order**, then check **Stock**.

✅ **Expected after completing:**
- Packaging cost = **ETB 4.50** (1 box @3 + 1 bag @1.5)
- **Burger Box −1** and **Carry Bag −1** in Stock
- Patty/Bun/Cheese drop by one burger's worth.

**Proves:** The "pack leftovers" flow — a dine-in order that also consumes
takeaway packaging and carries the takeaway fee, without becoming a takeaway.

---

## Scenario 7 — Receive stock with a quick adjustment

**Goal:** You bought buns off-book and want to add them fast.

**Steps:**
1. **Stock** → on **Burger Bun** click **Adjust**.
2. What happened = **Opening balance (add)**, Quantity = `50`, Reason = `restock`, **Record**.

✅ **Expected:** Burger Bun "In stock" goes **up by 50**.

**Proves:** Manual stock-in via the ledger (every change is recorded as a
movement; the on-hand quantity is kept by the database, not typed in directly).

---

## Scenario 8 — Receive stock properly via a Purchase (updates cost)

**Goal:** Record a supplier purchase that adds stock **and** updates average cost.

**Steps:**
1. Sidebar → **Purchases** → **+ New purchase**.
2. Line 1: item = **Beef Patty**, Qty = `50`, unit = `pcs`, unit price = `30`.
3. (Optional) Click **+ Add another item** for a second item.
4. **Save for later**.
5. In the list, the row shows **draft**. Click **Add to stock**.

✅ **Expected:**
- Row status becomes **completed** and shows the total (50 × 30 = **ETB 1,500.00**).
- Go to **Stock**: Beef Patty quantity **went up by 50**.
- Beef Patty **Avg cost** moved **between 25 and 30** (weighted average of old
  stock @25 and new @30).

**Proves:** The purchase workflow (draft → post), stock-in, and weighted-average
costing. (Unlike Scenario 7, a purchase also changes the item's average cost.)

---

## Scenario 9 — Remove stock (waste / spoilage)

**Goal:** 3 buns went stale and must be thrown away.

**Steps:**
1. **Stock** → **Burger Bun** → **Adjust**.
2. What happened = **Waste (remove)**, Quantity = `3`, Reason = `stale`, **Record**.

✅ **Expected:** Burger Bun "In stock" **drops by 3**. (You type a plain positive
amount; the chosen type decides whether it is added or removed.)

**Proves:** Stock-out for waste, recorded as a separate ledger reason (so
reports can tell waste apart from sales).

*(The same screen also has "Return to supplier (remove)" to send goods back, and
"Return into stock (add)" for items put back into storage.)*

---

## Scenario 10 — Low-stock alert

**Goal:** When an item falls to/below its minimum, it should be flagged.

**Steps:**
1. **Stock** → pick **Cheese** → **Adjust** → What happened = **Waste (remove)**,
   Quantity = a big amount like `4` → **Record** (brings it near/below min 1).
2. Go to the **Dashboard**.

✅ **Expected:** "Low stock alerts" card now lists **Cheese** in red with its
current vs. minimum quantity.

**Proves:** The low-stock reporting view.

> Tidy up afterwards: **Stock → Cheese → Adjust → Return into stock (add) `5`** to
> put it back.

---

## Scenario 11 — Cancel a completed order (stock comes back)

**Goal:** A takeaway order was wrong; cancelling it should return the stock.

**Steps:**
1. Note current Beef Patty quantity (Stock page).
2. **Orders** → **+ New order** → **Takeaway** → 1 Cheeseburger → **Create** →
   **Complete order**. (Patty drops by 1.)
3. The order is still open on screen — if closed, click the order row to reopen
   its detail. While it's **completed**, click **Cancel** and type a reason.

✅ **Expected:**
- Order status becomes **cancelled**.
- **Stock**: Beef Patty (and bun, cheese, box, bag) return to the value from
  step 1 — the sale was reversed.

**Proves:** Order cancellation **and** stock reversal for an already-completed
order (via a reversal entry, not by deleting history).

---

## Scenario 12 — Filter and review orders

**Goal:** Find today's orders and see their states.

**Steps:**
1. **Orders**. The **Date** filter defaults to today.
2. Change **Status** to **completed**, then **cancelled**, then back to **All**.
3. Click any row to open its detail (items, payments, totals).

✅ **Expected:** The list filters correctly; completed/cancelled/open badges are
colour-coded; opening a row shows its full breakdown.

**Proves:** Order listing, filtering, and the detail view.

---

## Scenario 13 — Reports reflect everything

**Goal:** The day's activity should roll up into reports.

**Steps:**
1. Sidebar → **Reports** (date range defaults to this month).

✅ **Expected:**
- **Top tiles:** Sales, Purchases, Est. profit are non-zero and roughly match
  what you sold/bought today.
- **Daily summary:** today's row shows Orders count, Sales, Food cost, Packaging,
  and Est. profit.
- **Best sellers:** **Cheeseburger** at the top with its total quantity.
- **Food cost %:** Cheeseburger shows a recipe cost and a percentage
  (≈ 41.4 / 250 ≈ **17%** for dine-in price).

**Proves:** The reporting views (daily summary, best sellers, food-cost %) and
that sales, costs, purchases and profit all tie together.

---

## Scenario 14 — Dashboard snapshot

**Goal:** The dashboard gives a live daily overview.

**Steps:**
1. Sidebar → **Dashboard**.

✅ **Expected:** "Sales today" and "Orders today" match your completed orders;
"Estimated profit" is positive; "Recent orders" lists what you just created.

**Proves:** The at-a-glance daily KPIs.

---

## Scenario 15 (optional) — Multi-restaurant isolation

**Goal:** Confirm one restaurant can never see another's data.

**Steps:**
1. Click **Sign out** (bottom of the sidebar).
2. On the login screen click **Create a restaurant**.
3. Make a new owner (use a *different* email, e.g. `test2@demo.test`, any
   password ≥ 6 chars) and restaurant name `Second Spot`.
4. You're logged into the new restaurant.

✅ **Expected:** The new restaurant has **no** menu items, **no** stock, **no**
orders — completely empty. None of Carmel Kitchen's data is visible.

**Proves:** Multi-tenant isolation (enforced by the database, not just the UI).

> Switch back: sign out and log in again as **owner@demo.test / password123**.

---

## What is NOT testable in the UI yet

These work in the backend API but have **no screen yet** (planned next):
recipe editor, packaging-rule editor, suppliers, staff & salaries, expenses,
daily cash closing, stock counts, and restaurant/member management. If you want
any of these as a screen next, tell me which and I'll build it.

---

## Troubleshooting (quick)

- **"Network Error" on login** → backend not running, or frontend not restarted
  after the `.env` change. Make sure Terminal 1 shows `listening on :4000`, open
  `http://localhost:4000/health` (should say `ok`), then restart the frontend
  (Ctrl+C → `npm run dev`) and open **http://localhost:5173** (use `localhost`).
- **`EADDRINUSE :::4000`** → an old backend is still running. PowerShell:
  `Get-NetTCPConnection -LocalPort 4000 -State Listen | Select -Expand OwningProcess -Unique | % { Stop-Process -Id $_ -Force }`, then `npm run dev`.
- **`migrate` says "type already exists"** → harmless; the database is already
  set up. (The script now skips an already-applied schema.)
- **Login "Invalid credentials"** → re-run `npm run seed` in the backend folder.
- **Database error on start** (`password authentication failed`, `ECONNREFUSED`,
  `database ... does not exist`) → check Postgres is running and the two URLs in
  `backend/.env` match your setup (`postgres`/`1234`, database `restaurant_erp`).

When stuck, copy the exact error (backend terminal / frontend terminal / browser
DevTools Console with F12) and send it over.
