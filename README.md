# REST-ERP — Restaurant ERP

A multi-restaurant ERP for restaurants: recipe-based stock control, a strict
stock ledger, orders (dine-in / takeaway / delivery), purchasing, staff &
salaries, expenses, cash closing, and reporting.

- **Backend:** Node.js + Express + PostgreSQL (JWT auth, Zod validation,
  Row-Level Security for tenant isolation). Business logic lives in the database
  (functions, triggers, RLS). See [`backend/`](backend/README.md).
- **Frontend:** React + Vite SPA. See [`frontend/`](frontend/README.md).
- **Database schema:** [`doc/restaurant_erp_schema.sql`](doc/restaurant_erp_schema.sql)
  (PostgreSQL 14+) — the source of truth.
- **How to test it:** scenario-based plan in [`doc/TESTING.md`](doc/TESTING.md).

## Quick start

```bash
# 1) Backend
cd backend
npm install
cp .env.example .env            # edit DB credentials + JWT secret
npm run migrate -- --roles      # create schema + the erp_app role
npm run seed                    # optional demo data
npm run dev                     # http://localhost:4000

# 2) Frontend (new terminal)
cd frontend
npm install
cp .env.example .env            # VITE_API_URL=/api (uses the Vite proxy)
npm run dev                     # http://localhost:5173
```

Demo login (after seeding): **owner@demo.test / password123**

## Project layout

```
backend/    Express API, database schema/migrations/seed
frontend/   React + Vite client
doc/        schema SQL, test plan, original spreadsheet
```

## Notes

- The API connects to PostgreSQL as a **non-owner role** (`erp_app`) so
  Row-Level Security is enforced and one restaurant can never see another's data.
- `.env` files are not committed. Copy the `.env.example` in each folder and fill
  in your own values.
