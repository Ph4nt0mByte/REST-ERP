import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_URL || '/api';

export const api = axios.create({ baseURL: BASE_URL });

// Keys used in localStorage.
const TOKEN_KEY = 'erp.token';
const RID_KEY = 'erp.restaurantId';

export const storage = {
  getToken: () => localStorage.getItem(TOKEN_KEY),
  setToken: (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY)),
  getRestaurantId: () => localStorage.getItem(RID_KEY),
  setRestaurantId: (id) =>
    id ? localStorage.setItem(RID_KEY, id) : localStorage.removeItem(RID_KEY),
};

// Attach auth token + restaurant context to every request.
api.interceptors.request.use((config) => {
  const token = storage.getToken();
  const rid = storage.getRestaurantId();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  if (rid) config.headers['X-Restaurant-Id'] = rid;
  return config;
});

// Surface a clean message and auto-logout on 401.
api.interceptors.response.use(
  (res) => res,
  (error) => {
    if (error.response?.status === 401 && storage.getToken()) {
      storage.setToken(null);
      storage.setRestaurantId(null);
      if (!location.pathname.startsWith('/login')) location.href = '/login';
    }
    const message =
      error.response?.data?.error ||
      error.response?.data?.message ||
      error.message ||
      'Request failed';
    error.friendlyMessage = message;
    return Promise.reject(error);
  }
);

// Convenience helpers returning the unwrapped `data`.
export const http = {
  get: (url, config) => api.get(url, config).then((r) => r.data?.data ?? r.data),
  post: (url, body, config) => api.post(url, body, config).then((r) => r.data?.data ?? r.data),
  patch: (url, body, config) => api.patch(url, body, config).then((r) => r.data?.data ?? r.data),
  put: (url, body, config) => api.put(url, body, config).then((r) => r.data?.data ?? r.data),
  del: (url, config) => api.delete(url, config).then((r) => r.data?.data ?? r.data),
};
