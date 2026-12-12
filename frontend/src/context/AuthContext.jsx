import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api, http, storage } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [restaurants, setRestaurants] = useState([]);
  const [restaurantId, setRestaurantIdState] = useState(storage.getRestaurantId());
  const [loading, setLoading] = useState(Boolean(storage.getToken()));

  // On first load, if a token exists, fetch the current user.
  useEffect(() => {
    let active = true;
    if (!storage.getToken()) {
      setLoading(false);
      return;
    }
    api
      .get('/auth/me')
      .then((r) => {
        if (!active) return;
        setUser(r.data.user);
        setRestaurants(r.data.restaurants);
        // Default the active restaurant if none selected or stale.
        const current = storage.getRestaurantId();
        const valid = r.data.restaurants.find((x) => x.id === current);
        const next = valid ? current : r.data.restaurants[0]?.id || null;
        storage.setRestaurantId(next);
        setRestaurantIdState(next);
      })
      .catch(() => {
        storage.setToken(null);
        storage.setRestaurantId(null);
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  function applySession({ token, user, restaurants }) {
    storage.setToken(token);
    setUser(user);
    setRestaurants(restaurants);
    const next = restaurants[0]?.id || null;
    storage.setRestaurantId(next);
    setRestaurantIdState(next);
  }

  async function login(identifier, password) {
    const data = await http.post('/auth/login', { identifier, password });
    applySession(data);
  }

  async function signup(payload) {
    const data = await http.post('/auth/signup', payload);
    applySession(data);
  }

  function selectRestaurant(id) {
    storage.setRestaurantId(id);
    setRestaurantIdState(id);
  }

  function logout() {
    storage.setToken(null);
    storage.setRestaurantId(null);
    setUser(null);
    setRestaurants([]);
    setRestaurantIdState(null);
  }

  const activeRestaurant = useMemo(
    () => restaurants.find((r) => r.id === restaurantId) || null,
    [restaurants, restaurantId]
  );

  const role = activeRestaurant?.role || null;

  const value = {
    user,
    restaurants,
    restaurantId,
    activeRestaurant,
    role,
    loading,
    isAuthed: Boolean(user),
    isAdmin: Boolean(user?.is_admin),
    login,
    signup,
    logout,
    selectRestaurant,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
