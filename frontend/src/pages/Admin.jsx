import { useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Empty, Modal, Field } from '../components/ui';
import { date } from '../lib/format';

// Platform super-admin screen: every restaurant, and a way to create a new
// owner together with their restaurant.
export default function Admin() {
  const stats = useFetch('/admin/stats', []);
  const restaurants = useFetch('/admin/restaurants', []);
  const [creating, setCreating] = useState(false);
  const [pwFor, setPwFor] = useState(null); // restaurant whose owner password we're resetting
  const [error, setError] = useState(null);

  async function toggleActive(r) {
    setError(null);
    try {
      await http.patch(`/admin/restaurants/${r.id}`, { is_active: !r.is_active });
      restaurants.reload();
      stats.reload();
    } catch (e) {
      setError(e.friendlyMessage);
    }
  }

  const s = stats.data || {};

  return (
    <>
      <div className="grid cols-4">
        <Stat label="Restaurants" value={s.restaurants ?? '—'} />
        <Stat label="Active" value={s.active_restaurants ?? '—'} />
        <Stat label="Users" value={s.users ?? '—'} />
        <Stat label="Admins" value={s.admins ?? '—'} />
      </div>

      <div className="card mt">
        <div className="flex between items-center">
          <h3 style={{ margin: 0 }}>Restaurants</h3>
          <button className="btn primary" onClick={() => setCreating(true)}>+ New restaurant &amp; owner</button>
        </div>

        <Alert>{error}</Alert>

        {restaurants.loading ? (
          <Spinner />
        ) : restaurants.error ? (
          <Alert>{restaurants.error}</Alert>
        ) : restaurants.data?.length ? (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="stack">
              <thead>
                <tr>
                  <th>Restaurant</th>
                  <th>Owner</th>
                  <th className="num">Members</th>
                  <th>Currency</th>
                  <th>Created</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {restaurants.data.map((r) => (
                  <tr key={r.id}>
                    <td data-label="Restaurant"><strong>{r.name}</strong></td>
                    <td data-label="Owner" className="muted">
                      {r.owner_name || '—'}
                      {(r.owner_email || r.owner_phone) && (
                        <div style={{ fontSize: 12 }}>{r.owner_email || r.owner_phone}</div>
                      )}
                    </td>
                    <td data-label="Members" className="num">{r.member_count}</td>
                    <td data-label="Currency">{r.currency}</td>
                    <td data-label="Created" className="muted">{date(r.created_at)}</td>
                    <td data-label="Status">
                      {r.is_active
                        ? <span className="badge completed">active</span>
                        : <span className="badge cancelled">disabled</span>}
                    </td>
                    <td className="right">
                      <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
                        {r.owner_id && (
                          <button className="btn sm" onClick={() => setPwFor(r)}>
                            Reset password
                          </button>
                        )}
                        <button className="btn sm" onClick={() => toggleActive(r)}>
                          {r.is_active ? 'Disable' : 'Enable'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No restaurants yet. Create the first one.</Empty>
        )}
      </div>

      {creating && (
        <NewRestaurantModal
          onClose={() => setCreating(false)}
          onSaved={() => { setCreating(false); restaurants.reload(); stats.reload(); }}
        />
      )}

      {pwFor && (
        <ResetOwnerPasswordModal
          restaurant={pwFor}
          onClose={() => setPwFor(null)}
          onSaved={() => setPwFor(null)}
        />
      )}
    </>
  );
}

// Platform admin resets an owner's login password (e.g. the owner forgot it).
function ResetOwnerPasswordModal({ restaurant, onClose, onSaved }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function save() {
    setError(null);
    setBusy(true);
    try {
      await http.post(`/admin/users/${restaurant.owner_id}/reset-password`, { password });
      setDone(true);
      setTimeout(onSaved, 900);
    } catch (e) {
      setError(e.friendlyMessage);
      setBusy(false);
    }
  }

  const who = restaurant.owner_email || restaurant.owner_phone || restaurant.owner_name;

  return (
    <Modal
      title={`Reset owner password — ${restaurant.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || done || password.length < 6} onClick={save}>
            {done ? 'Saved ✓' : busy ? 'Saving…' : 'Reset password'}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <div className="muted" style={{ fontSize: 13, marginBottom: 10 }}>
        Setting a new password for <strong>{restaurant.owner_name}</strong>
        {who && who !== restaurant.owner_name ? <> ({who})</> : null}. Share it with them
        so they can sign in, then have them change it.
      </div>
      <Field label="New password">
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={6}
          autoFocus
        />
      </Field>
      <div className="muted" style={{ fontSize: 12 }}>At least 6 characters.</div>
    </Modal>
  );
}

function Stat({ label, value }) {
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
    </div>
  );
}

function NewRestaurantModal({ onClose, onSaved }) {
  const [form, setForm] = useState({
    name: '',
    currency: 'ETB',
    owner_name: '',
    owner_email: '',
    owner_phone: '',
    owner_password: '',
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setError(null);
    setBusy(true);
    try {
      await http.post('/admin/restaurants', {
        restaurant: { name: form.name, currency: form.currency || undefined },
        owner: {
          full_name: form.owner_name,
          email: form.owner_email || undefined,
          phone: form.owner_phone || undefined,
          password: form.owner_password || undefined,
        },
      });
      onSaved();
    } catch (e) {
      setError(e.friendlyMessage);
      setBusy(false);
    }
  }

  const valid =
    form.name &&
    form.owner_name &&
    (form.owner_email || form.owner_phone) &&
    form.owner_password.length >= 6;

  return (
    <Modal
      title="New restaurant & owner"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !valid} onClick={save}>
            {busy ? 'Creating…' : 'Create'}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <div className="inline">
        <Field label="Restaurant name">
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Currency">
          <input value={form.currency} maxLength={3} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} />
        </Field>
      </div>

      <div style={{ fontWeight: 600, margin: '10px 0 6px' }}>Owner login</div>
      <Field label="Owner name">
        <input value={form.owner_name} onChange={(e) => setForm({ ...form, owner_name: e.target.value })} />
      </Field>
      <div className="inline">
        <Field label="Email">
          <input type="email" value={form.owner_email} onChange={(e) => setForm({ ...form, owner_email: e.target.value })} />
        </Field>
        <Field label="Phone">
          <input value={form.owner_phone} onChange={(e) => setForm({ ...form, owner_phone: e.target.value })} />
        </Field>
      </div>
      <Field label="Temporary password">
        <input type="password" value={form.owner_password} onChange={(e) => setForm({ ...form, owner_password: e.target.value })} minLength={6} />
      </Field>
      <div className="muted" style={{ fontSize: 12 }}>
        The owner signs in with their email or phone and this password. If a login with that
        email/phone already exists, it is linked as the owner instead.
      </div>
    </Modal>
  );
}
