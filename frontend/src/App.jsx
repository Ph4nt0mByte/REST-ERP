import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { Spinner } from './components/ui';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Orders from './pages/Orders';
import Menu from './pages/Menu';
import Stock from './pages/Stock';
import Purchases from './pages/Purchases';
import Reports from './pages/Reports';

function Protected({ children }) {
  const { isAuthed, loading } = useAuth();
  if (loading) return <div className="auth-wrap"><Spinner label="Loading…" /></div>;
  return isAuthed ? children : <Navigate to="/login" replace />;
}

function PublicOnly({ children }) {
  const { isAuthed, loading } = useAuth();
  if (loading) return <div className="auth-wrap"><Spinner label="Loading…" /></div>;
  return isAuthed ? <Navigate to="/" replace /> : children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
          <Route
            path="/"
            element={
              <Protected>
                <Layout />
              </Protected>
            }
          >
            <Route index element={<Dashboard />} />
            <Route path="orders" element={<Orders />} />
            <Route path="menu" element={<Menu />} />
            <Route path="stock" element={<Stock />} />
            <Route path="purchases" element={<Purchases />} />
            <Route path="reports" element={<Reports />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
