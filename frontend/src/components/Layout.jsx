import { useState } from 'react';
import { NavLink, Outlet, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

// Nav items, each with the roles allowed to see them. Owners/managers see
// everything; a cashier sees the till, orders and history; a storekeeper sees
// stock and purchases.
const NAV = [
  { to: '/', label: 'Dashboard', end: true, roles: ['owner', 'manager'] },
  { to: '/cashier', label: 'Cashier', roles: ['owner', 'manager', 'cashier'] },
  { to: '/orders', label: 'Orders', roles: ['owner', 'manager', 'cashier'] },
  { to: '/history', label: 'History', roles: ['owner', 'manager', 'cashier'] },
  { to: '/menu', label: 'Menu', roles: ['owner', 'manager'] },
  { to: '/stock', label: 'Stock', roles: ['owner', 'manager', 'storekeeper'] },
  { to: '/purchases', label: 'Purchases', roles: ['owner', 'manager', 'storekeeper'] },
  { to: '/reports', label: 'Reports', roles: ['owner', 'manager'] },
  { to: '/staff', label: 'Team & access', roles: ['owner', 'manager'] },
];

export default function Layout() {
  const { user, role, restaurants, activeRestaurant, selectRestaurant, logout, isAdmin } = useAuth();
  const [navOpen, setNavOpen] = useState(false);

  const items = NAV.filter((n) => !role || n.roles.includes(role));

  return (
    <div className={`app-shell${navOpen ? ' nav-open' : ''}`}>
      <div className="sidebar-backdrop" onClick={() => setNavOpen(false)} />

      <aside className="sidebar">
        <div className="brand">
          <span className="dot" />
          Restaurant ERP
        </div>
        <nav>
          {items.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setNavOpen(false)}>
              {n.label}
            </NavLink>
          ))}
          {isAdmin && (
            <Link to="/admin" className="nav-admin" onClick={() => setNavOpen(false)}>
              ⚙ Admin
            </Link>
          )}
        </nav>
        <div className="sb-footer">
          <div style={{ fontSize: 13, color: '#fff', fontWeight: 600 }}>{user?.full_name}</div>
          <div style={{ fontSize: 12, color: '#9aa3b2', marginBottom: 10 }}>
            {activeRestaurant?.role}
          </div>
          <button className="btn sm" style={{ width: '100%' }} onClick={logout}>
            Sign out
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="hamburger"
              aria-label="Open menu"
              onClick={() => setNavOpen((v) => !v)}
            >
              <span />
            </button>
            <h1>{activeRestaurant?.name || 'Restaurant'}</h1>
          </div>
          {restaurants.length > 1 && (
            <select
              className="rest-select"
              value={activeRestaurant?.id || ''}
              onChange={(e) => selectRestaurant(e.target.value)}
            >
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          )}
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

// Minimal shell for the platform super-admin (no restaurant context needed).
export function AdminLayout() {
  const { user, restaurants, logout } = useAuth();
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="dot" />
          ERP · Admin
        </div>
        <nav>
          <NavLink to="/admin" end>Restaurants</NavLink>
          {restaurants.length > 0 && (
            <Link to="/" className="nav-admin">↩ Open app</Link>
          )}
        </nav>
        <div className="sb-footer">
          <div style={{ fontSize: 13, color: '#fff', fontWeight: 600 }}>{user?.full_name}</div>
          <div style={{ fontSize: 12, color: '#9aa3b2', marginBottom: 10 }}>platform admin</div>
          <button className="btn sm" style={{ width: '100%' }} onClick={logout}>
            Sign out
          </button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="topbar-left">
            <h1>Platform admin</h1>
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
