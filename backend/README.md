# Restaurant ERP — Backend

Node.js + Express + PostgreSQL REST API for a **multi-restaurant** restaurant ERP:
recipe-based stock deduction, a strict stock ledger, orders (dine-in / takeaway /
delivery), purchases, staff & salaries, expenses, cash closing, and reporting.

The database schema (`src/db/schema.sql`) is the source of truth. Business logic
that must stay correct — stock movements, order completion, purchase posting,
average costing, tenant isolation — lives in the database as functions, triggers
and **Row-Level Security**. The API is a thin, validated layer over it.

---

## Tech stack

- **Node.js 18+**, **Express 4**
- **PostgreSQL 14+** (`pg`)
- **JWT** auth (`jsonwebtoken`) + **bcryptjs**
- **Zod** request validation
- `helmet`, `cors`, `morgan`, `express-rate-limit`

---

## Project layout

```
backend/
├─ src/
│  ├─ server.js              # process entry (listen + graceful shutdown)
│  ├─ app.js                 # express app, global middleware, mounts /api
│  ├─ config/                # env loading + typed config
│  ├─ db/
│  │  ├─ pool.js             # pg pool (APP role — RLS enforced)
│  │  ├─ index.js            # query(), withTenant(), withTransaction()
│  │  ├─ schema.sql          # full database schema (copied from /doc)
│  │  ├─ roles.sql           # creates the erp_app role + grants
│  │  ├─ migrate.js          # runs schema.sql / roles.sql (admin connection)
│  │  └─ seed.js             # demo restaurant + data
│  ├─ middleware/            # auth, tenant, authorize, validate, errors
│  ├─ utils/                 # ApiError, jwt, password, schemas, crudFactory
│  └─ modules/               # one folder per domain (routes + controllers)
│     ├─ auth/ restaurants/ units/
│     ├─ stock/ menu/ suppliers/ purchases/ orders/
│     ├─ staff/ finance/ tables/ reports/
│  └─ routes/index.js        # wires every module under /api
├─ .env.example
└─ package.json
```

---

## Setup

### 1. Install

```bash
cd backend
npm install
cp .env.example .env     # then edit .env
```

### 2. Configure `.env`

| Variable             | Purpose |
|----------------------|---------|
| `DATABASE_ADMIN_URL` | Owner/superuser connection — used **only** by `migrate`. |
| `DATABASE_URL`       | The app connection. **Must be a non-owner role** (`erp_app`) so RLS applies. |
| `JWT_SECRET`         | Long random string. |
| `CORS_ORIGIN`        | Frontend origin(s), comma-separated (Vite dev = `http://localhost:5173`). |

### 3. Create the database and run migrations

Create an empty database (e.g. `restaurant_erp`) and point `DATABASE_ADMIN_URL`
at it, then:

```bash
# create schema, then create the erp_app role + grants
npm run migrate -- --roles
```

> ⚠️ **Why a separate role?** Row-Level Security is bypassed by the table owner.
> The API therefore connects as `erp_app` (a plain `LOGIN` role), so a bug can
> never leak one restaurant's data to another. Change the password in
> `roles.sql` to match `DATABASE_URL`.

### 4. (optional) Seed demo data

```bash
npm run seed
# Login: owner@demo.test / password123
```

### 5. Run

```bash
npm run dev      # nodemon
# or
npm start
```

Health check: `GET http://localhost:4000/health`

---

## How tenancy works (important)

Every request to a secured endpoint must carry:

- `Authorization: Bearer <token>` — identifies the **user**.
- `X-Restaurant-Id: <uuid>` — selects the **restaurant** (tenant).

The `tenant` middleware verifies the user belongs to that restaurant and reads
their role. Each tenant-scoped query then runs inside a transaction that sets
`app.restaurant_id`, so PostgreSQL RLS limits every statement to that restaurant.

Reporting **views** run as their owner (which bypasses RLS), so report queries
additionally filter by `restaurant_id` explicitly — that filter is the tenant
boundary for reports and must not be removed.

Roles: `owner`, `manager`, `cashier`, `waiter`, `kitchen`, `storekeeper`.
Write access to configuration (menu, recipes, stock, staff, settings) is limited
by role; see each route file.

---

## API reference

Base path: **`/api`**. All bodies and responses are JSON. Successful responses
are wrapped as `{ "data": ... }`; errors as `{ "error": "...", "details"?: ... }`.

### Auth (public)

| Method | Path | Notes |
|---|---|---|
| POST | `/api/auth/signup` | Creates an owner **and** their first restaurant. Returns `{ token, user, restaurants }`. |
| POST | `/api/auth/login` | Body `{ identifier, password }` (identifier = email or phone). |
| GET  | `/api/auth/me` | Current user + their restaurants (needs token). |

All routes below require **token + `X-Restaurant-Id`**.

### Restaurant & settings
- `GET/PATCH /api/restaurant`
- `GET/POST /api/restaurant/members`, `PATCH/DELETE /api/restaurant/members/:userId`
- `GET /api/restaurant/order-type-settings`, `PUT /api/restaurant/order-type-settings/:order_type`

### Reference
- `GET /api/units`

### Unit conversion
Stock is kept in one unit per item, but purchases and recipes may use any unit.
kg↔g and l↔ml are fixed; the rest comes from three values on the stock item:
`grams_per_piece`, `ml_per_piece` and `grams_per_ml`. Common ingredients get a
general estimate by name (table `general_measures`, weights as bought: with peel
and shell). A value sent through the API is the restaurant's own and always wins;
send `null` to go back to the estimate. If a value is missing, the purchase or
recipe line is refused with a message instead of being guessed. All conversion
goes through the database function `to_stock_qty()`.

### Stock
- `GET/POST /api/stock-categories`, `GET/PATCH/DELETE …/:id`
- `GET/POST /api/stock-items` (filters: `category_id`, `kind`, `is_active`), `GET/PATCH/DELETE …/:id`
- `GET/POST /api/stock-movements` — append-only ledger. POST records a manual add (`opening`, `return_to_stock`) or removal (`waste`, `return_to_supplier`); the sign must match the direction. (`manual_adjust` is still accepted for admin corrections but is no longer offered in the UI.) (`current_qty` is maintained by a DB trigger.)
- Stock counts:
  - `GET/POST /api/stock-counts`, `GET/DELETE …/:id`
  - `PUT /api/stock-counts/:id/lines` — submit counted quantities (system qty snapshotted automatically)
  - `POST /api/stock-counts/:id/post` — apply differences to stock (`post_stock_count`)

### Menu & recipes
- `GET/POST /api/menu-categories`, `GET/PATCH/DELETE …/:id`
- `GET/POST /api/menu-items` (filters: `category_id`, `is_available`), `GET/PATCH/DELETE …/:id`
- `GET/POST /api/recipes` (filters: `menu_item_id`, `stock_item_id`), `GET/PATCH/DELETE …/:id`
- Packaging rules: `…/api/packaging-rules/item` and `…/api/packaging-rules/order` (full CRUD)

### Purchasing
- `GET/POST /api/suppliers`, `GET/PATCH/DELETE …/:id`
- Purchases:
  - `GET/POST /api/purchases`, `GET …/:id` (with lines), `PATCH …/:id`, `DELETE …/:id`
  - `PUT /api/purchases/:id/lines` — replace lines (draft only)
  - `POST /api/purchases/:id/post` — add to stock + update weighted-average cost (`post_purchase`)

### Orders
- `GET/POST /api/orders` (filters: `business_date`, `status`, `order_type`, `table_id`)
- `GET /api/orders/:id` — header + items + payments
- `PATCH /api/orders/:id` — edit header while open
- Items: `POST /api/orders/:id/items`, `PATCH …/items/:itemId`, `DELETE …/items/:itemId`
- Payments: `POST /api/orders/:id/payments`, `DELETE …/payments/:paymentId`
- `POST /api/orders/:id/complete` — deduct recipe + packaging stock, finalise totals (`complete_order`)
- `POST /api/orders/:id/cancel` — body `{ reason }`; returns stock if already completed (`cancel_order`)

### Staff & finance
- `GET/POST /api/staff` (filter: `is_active`), `GET/PATCH/DELETE …/:id`
- `GET/POST /api/salary-payments` (filter: `staff_id`), `GET/PATCH/DELETE …/:id`
- `GET/POST /api/payment-methods`, `GET/PATCH/DELETE …/:id`
- `GET/POST /api/expense-categories`, `GET/PATCH/DELETE …/:id`
- `GET/POST /api/expenses` (filters: `category_id`, `expense_date`), `GET/PATCH/DELETE …/:id`
- `GET/POST /api/dining-tables`, `GET/PATCH/DELETE …/:id`
- Daily closing:
  - `GET /api/daily-closings`, `GET /api/daily-closings/:business_date`
  - `GET /api/daily-closings/:business_date/expected` — computed expected cash
  - `PUT /api/daily-closings/:business_date` — upsert closing (recomputes expected cash)

### Reports
- `GET /api/reports/daily-summary?from=&to=` — the old DASHBOARD
- `GET /api/reports/low-stock`
- `GET /api/reports/menu-cost` — recipe cost + food-cost %
- `GET /api/reports/daily-payments?from=&to=`
- `GET /api/reports/item-sales?from=&to=` — best sellers

---

## Quick smoke test (after seeding)

```bash
# login
curl -s localhost:4000/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"identifier":"owner@demo.test","password":"password123"}'

# use the returned token + restaurant id
TOKEN=...; RID=...
curl -s localhost:4000/api/menu-items -H "authorization: Bearer $TOKEN" -H "x-restaurant-id: $RID"
```

---

## Notes for the frontend (next phase)

- Base URL `http://localhost:4000/api`; send `Authorization` + `X-Restaurant-Id`
  on every call after login.
- After login you receive the user's restaurants; let the user pick one and keep
  its id for the header.
- Error shape is consistent (`{ error, details }`), with `details` carrying Zod
  field errors on `400`.
