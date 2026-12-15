import { useState } from 'react';
import { NavLink, Outlet, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

// Nav items, each with the roles allowed to see them. For now a cashier has the
// same access as the owner (we'll narrow it later); a storekeeper sees stock and
// purchases only.
const OWNER_LEVEL = ['owner', 'manager', 'cashier'];
const NAV = [
  { to: '/', label: 'Dashboard', end: true, roles: OWNER_LEVEL },
  { to: '/orders', label: 'Orders', roles: OWNER_LEVEL },
  { to: '/history', label: 'History', roles: OWNER_LEVEL },
  { to: '/menu', label: 'Menu', roles: OWNER_LEVEL },
  { to: '/stock', label: 'Stock', roles: [...OWNER_LEVEL, 'storekeeper'] },
  { to: '/purchases', label: 'Purchases', roles: [...OWNER_LEVEL, 'storekeeper'] },
  { to: '/reports', label: 'Reports', roles: OWNER_LEVEL },
  { to: '/users', label: 'User management', roles: ['owner', 'manager'] },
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
  const [navOpen, setNavOpen] = useState(false);
  return (
    <div className={`app-shell${navOpen ? ' nav-open' : ''}`}>
      <div className="sidebar-backdrop" onClick={() => setNavOpen(false)} />
      <aside className="sidebar">
        <div className="brand">
          <span className="dot" />
          ERP · Admin
        </div>
        <nav>
          <NavLink to="/admin" end onClick={() => setNavOpen(false)}>Restaurants</NavLink>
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
            <button className="hamburger" aria-label="Open menu" onClick={() => setNavOpen((v) => !v)}>
              <span />
            </button>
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
