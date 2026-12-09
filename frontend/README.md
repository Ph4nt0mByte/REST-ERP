# Restaurant ERP — Frontend

React + Vite single-page app for the Restaurant ERP backend.

## Stack
- **React 18** + **Vite 5**
- **react-router-dom** for routing
- **axios** API client (token + `X-Restaurant-Id` injected automatically)
- Plain CSS design system (`src/index.css`) — no UI framework

## Setup

```bash
cd frontend
npm install
cp .env.example .env     # VITE_API_URL defaults to http://localhost:4000/api
npm run dev              # http://localhost:5173
```

The backend must be running (see `../backend`). In dev, Vite also proxies
`/api` → `http://localhost:4000`, so a relative `VITE_API_URL=/api` works too.

Demo login (after running the backend seed): **owner@demo.test / password123**

## Structure

```
src/
├─ main.jsx                # entry
├─ App.jsx                 # router + public/protected route guards
├─ index.css               # design system
├─ lib/
│  ├─ api.js               # axios instance, interceptors, http helpers, storage
│  └─ format.js            # money / number / date helpers
├─ context/AuthContext.jsx # auth state, login/signup/logout, restaurant switch
├─ hooks/useFetch.js       # simple data-fetching hook
├─ components/
│  ├─ Layout.jsx           # sidebar + topbar + restaurant switcher
│  └─ ui.jsx               # Spinner, Alert, Empty, Badge, Modal, Field
└─ pages/
   ├─ Login.jsx            # sign in / sign up (creates owner + restaurant)
   ├─ Dashboard.jsx        # today's KPIs, low stock, recent orders
   ├─ Orders.jsx           # list + create (POS cart) + complete/cancel + payments
   ├─ Menu.jsx             # menu items CRUD
   ├─ Stock.jsx            # stock items CRUD + manual stock adjustments
   ├─ Purchases.jsx        # draft purchases + post to stock
   └─ Reports.jsx          # daily summary, best sellers, food-cost %
```

## How auth/tenancy works
On login/signup the token is stored in `localStorage` and the first restaurant
is selected. Every request sends `Authorization: Bearer <token>` and
`X-Restaurant-Id: <id>`. A `401` clears the session and redirects to `/login`.
Users in more than one restaurant get a switcher in the top bar.

## What's implemented vs. next
Implemented: auth, dashboard, full order lifecycle, menu & stock management,
purchasing, and reports — the core daily workflow.

Not yet built (backend endpoints already exist): recipes & packaging-rule
editors, suppliers, staff & salaries, expenses, daily cash closing, payment
methods, dining tables, and restaurant/member settings. These are
straightforward to add following the same page patterns.
