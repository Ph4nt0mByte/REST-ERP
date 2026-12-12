import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Spinner } from './components/ui';
import Layout, { AdminLayout } from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Orders from './pages/Orders';
import Cashier from './pages/Cashier';
import History from './pages/History';
import Menu from './pages/Menu';
import Stock from './pages/Stock';
import Purchases from './pages/Purchases';
import Reports from './pages/Reports';
import Team from './pages/Team';
import Admin from './pages/Admin';

// Where a given role should land / be sent when it hits a page it can't see.
function homeFor(role) {
  if (role === 'cashier') return '/cashier';
  if (role === 'storekeeper') return '/stock';
  return '/';
}

function Protected({ children }) {
  const { isAuthed, loading, restaurants, isAdmin } = useAuth();
  if (loading) return <div className="auth-wrap"><Spinner label="Loading…" /></div>;
  if (!isAuthed) return <Navigate to="/login" replace />;
  // An admin with no restaurant of their own belongs on the admin screen.
  if (restaurants.length === 0) {
    if (isAdmin) return <Navigate to="/admin" replace />;
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <h2>No restaurant yet</h2>
          <div className="sub">Your account isn’t linked to a restaurant. Ask an admin to add you.</div>
        </div>
      </div>
    );
  }
  return children;
}

function AdminProtected({ children }) {
  const { isAuthed, isAdmin, loading } = useAuth();
  if (loading) return <div className="auth-wrap"><Spinner label="Loading…" /></div>;
  if (!isAuthed) return <Navigate to="/login" replace />;
  return isAdmin ? children : <Navigate to="/" replace />;
}

function PublicOnly({ children }) {
  const { isAuthed, loading, isAdmin, restaurants } = useAuth();
  if (loading) return <div className="auth-wrap"><Spinner label="Loading…" /></div>;
  if (!isAuthed) return children;
  if (isAdmin && restaurants.length === 0) return <Navigate to="/admin" replace />;
  return <Navigate to="/" replace />;
}

// Gate a page to certain roles; otherwise send the user to their own home.
function RoleRoute({ allow, children }) {
  const { role } = useAuth();
  if (role && !allow.includes(role)) return <Navigate to={homeFor(role)} replace />;
  return children;
}

// The index route: cashiers/storekeepers get their own home, everyone else the dashboard.
function Home() {
  const { role } = useAuth();
  if (role === 'cashier') return <Navigate to="/cashier" replace />;
  if (role === 'storekeeper') return <Navigate to="/stock" replace />;
  return <Dashboard />;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />

          <Route path="/admin" element={<AdminProtected><AdminLayout /></AdminProtected>}>
            <Route index element={<Admin />} />
          </Route>

          <Route path="/" element={<Protected><Layout /></Protected>}>
            <Route index element={<Home />} />
            <Route path="cashier" element={<RoleRoute allow={['owner', 'manager', 'cashier']}><Cashier /></RoleRoute>} />
            <Route path="orders" element={<RoleRoute allow={['owner', 'manager', 'cashier']}><Orders /></RoleRoute>} />
            <Route path="history" element={<RoleRoute allow={['owner', 'manager', 'cashier']}><History /></RoleRoute>} />
            <Route path="menu" element={<RoleRoute allow={['owner', 'manager']}><Menu /></RoleRoute>} />
            <Route path="stock" element={<RoleRoute allow={['owner', 'manager', 'storekeeper']}><Stock /></RoleRoute>} />
            <Route path="purchases" element={<RoleRoute allow={['owner', 'manager', 'storekeeper']}><Purchases /></RoleRoute>} />
            <Route path="reports" element={<RoleRoute allow={['owner', 'manager']}><Reports /></RoleRoute>} />
            <Route path="staff" element={<RoleRoute allow={['owner', 'manager']}><Team /></RoleRoute>} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
