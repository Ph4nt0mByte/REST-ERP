import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const NAV = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/orders', label: 'Orders' },
  { to: '/menu', label: 'Menu' },
  { to: '/stock', label: 'Stock' },
  { to: '/purchases', label: 'Purchases' },
  { to: '/reports', label: 'Reports' },
];

export default function Layout() {
  const { user, restaurants, activeRestaurant, selectRestaurant, logout } = useAuth();
  const [navOpen, setNavOpen] = useState(false);

  return (
    <div className={`app-shell${navOpen ? ' nav-open' : ''}`}>
      <div className="sidebar-backdrop" onClick={() => setNavOpen(false)} />

      <aside className="sidebar">
        <div className="brand">
          <span className="dot" />
          Restaurant ERP
        </div>
        <nav>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} onClick={() => setNavOpen(false)}>
              {n.label}
            </NavLink>
          ))}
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
