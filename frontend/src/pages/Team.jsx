import { useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Empty, Modal, Field } from '../components/ui';
import { useAuth } from '../context/AuthContext';

// Roles an owner can hand out as a login here. Owners/managers run the place;
// cashiers run the till. Waitresses do NOT log in — they are staff records
// (below) that get assigned to tables.
const LOGIN_ROLES = [
  { value: 'cashier', label: 'Cashier' },
  { value: 'manager', label: 'Manager' },
];

export default function Team() {
  return (
    <>
      <Logins />
      <Waitresses />
      <Tables />
    </>
  );
}

/* ----------------------------- Logins ----------------------------- */
function Logins() {
  const { user } = useAuth();
  const members = useFetch('/restaurant/members', []);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState(null);

  async function changeRole(userId, role) {
    setError(null);
    try {
      await http.patch(`/restaurant/members/${userId}`, { role });
      members.reload();
    } catch (e) {
      setError(e.friendlyMessage);
    }
  }
  async function remove(userId) {
    if (!confirm('Remove this login from the restaurant?')) return;
    setError(null);
    try {
      await http.del(`/restaurant/members/${userId}`);
      members.reload();
    } catch (e) {
      setError(e.friendlyMessage);
    }
  }

  return (
    <div className="card">
      <div className="flex between items-center">
        <div>
          <h3 style={{ margin: 0 }}>Logins &amp; access</h3>
          <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
            People who can sign in. Create a cashier so they can run the till.
          </div>
        </div>
        <button className="btn primary" onClick={() => setAdding(true)}>+ New login</button>
      </div>

      <Alert>{error}</Alert>

      {members.loading ? (
        <Spinner />
      ) : members.data?.length ? (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email / phone</th>
                <th>Role</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {members.data.map((m) => {
                const isMe = m.user_id === user?.id;
                const isOwner = m.role === 'owner';
                return (
                  <tr key={m.user_id}>
                    <td>{m.full_name}{isMe && <span className="muted"> (you)</span>}</td>
                    <td className="muted">{m.email || m.phone || '—'}</td>
                    <td>
                      {isOwner || isMe ? (
                        <span className="badge gray">{m.role}</span>
                      ) : (
                        <select value={m.role} onChange={(e) => changeRole(m.user_id, e.target.value)}>
                          {LOGIN_ROLES.map((r) => (
                            <option key={r.value} value={r.value}>{r.label}</option>
                          ))}
                          {!LOGIN_ROLES.some((r) => r.value === m.role) && (
                            <option value={m.role}>{m.role}</option>
                          )}
                        </select>
                      )}
                    </td>
                    <td className="right">
                      {!isOwner && !isMe && (
                        <button className="btn sm danger" onClick={() => remove(m.user_id)}>Remove</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No logins yet.</Empty>
      )}

      {adding && (
        <NewLoginModal onClose={() => setAdding(false)} onSaved={() => { setAdding(false); members.reload(); }} />
      )}
    </div>
  );
}

function NewLoginModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', password: '', role: 'cashier' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setError(null);
    setBusy(true);
    try {
      await http.post('/restaurant/members', {
        full_name: form.full_name,
        email: form.email || undefined,
        phone: form.phone || undefined,
        password: form.password,
        role: form.role,
      });
      onSaved();
    } catch (e) {
      setError(e.friendlyMessage);
      setBusy(false);
    }
  }

  const valid = form.full_name && form.password.length >= 6 && (form.email || form.phone);

  return (
    <Modal
      title="New login"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !valid} onClick={save}>
            {busy ? 'Saving…' : 'Create login'}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <Field label="Full name">
        <input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
      </Field>
      <Field label="Role">
        <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
          {LOGIN_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
      </Field>
      <div className="inline">
        <Field label="Email (optional)">
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <Field label="Phone (optional)">
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </Field>
      </div>
      <Field label="Password (they sign in with this)">
        <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} minLength={6} />
      </Field>
      <div className="muted" style={{ fontSize: 12 }}>
        They sign in with their email or phone and this password. Needs at least one of email / phone.
      </div>
    </Modal>
  );
}

/* --------------------------- Waitresses --------------------------- */
function Waitresses() {
  const staff = useFetch('/staff?is_active=true&limit=200', []);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState(null);

  async function deactivate(s) {
    if (!confirm(`Remove ${s.full_name} from the active staff list?`)) return;
    setError(null);
    try {
      await http.patch(`/staff/${s.id}`, { is_active: false });
      staff.reload();
    } catch (e) {
      setError(e.friendlyMessage);
    }
  }

  return (
    <div className="card">
      <div className="flex between items-center">
        <div>
          <h3 style={{ margin: 0 }}>Waitresses &amp; staff</h3>
          <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
            Register the people who serve tables. They don't log in — assign them to tables below.
          </div>
        </div>
        <button className="btn primary" onClick={() => setEditing({})}>+ New waitress</button>
      </div>

      <Alert>{error}</Alert>

      {staff.loading ? (
        <Spinner />
      ) : staff.data?.length ? (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Position</th>
                <th>Phone</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {staff.data.map((s) => (
                <tr key={s.id}>
                  <td>{s.full_name}</td>
                  <td className="muted">{s.position || 'Waiter'}</td>
                  <td className="muted">{s.phone || '—'}</td>
                  <td className="right">
                    <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
                      <button className="btn sm" onClick={() => setEditing(s)}>Edit</button>
                      <button className="btn sm danger" onClick={() => deactivate(s)}>Remove</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No staff yet.</Empty>
      )}

      {editing && (
        <WaitressModal staff={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); staff.reload(); }} />
      )}
    </div>
  );
}

function WaitressModal({ staff, onClose, onSaved }) {
  const isNew = !staff.id;
  const [form, setForm] = useState({
    full_name: staff.full_name || '',
    phone: staff.phone || '',
    position: staff.position || 'Waiter',
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setError(null);
    setBusy(true);
    try {
      if (isNew) await http.post('/staff', form);
      else await http.patch(`/staff/${staff.id}`, form);
      onSaved();
    } catch (e) {
      setError(e.friendlyMessage);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={isNew ? 'New waitress' : 'Edit staff'}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !form.full_name} onClick={save}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <Field label="Full name">
        <input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
      </Field>
      <div className="inline">
        <Field label="Position">
          <input value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })} placeholder="Waiter" />
        </Field>
        <Field label="Phone (optional)">
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

/* ----------------------------- Tables ----------------------------- */
function Tables() {
  const tables = useFetch('/dining-tables', []);
  const staff = useFetch('/staff?is_active=true&limit=200', []);
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function assign(tableId, waiterId) {
    setError(null);
    try {
      await http.patch(`/dining-tables/${tableId}`, { waiter_id: waiterId || null });
      tables.reload();
    } catch (e) {
      setError(e.friendlyMessage);
    }
  }
  async function addTable() {
    if (!newLabel.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await http.post('/dining-tables', { label: newLabel.trim() });
      setNewLabel('');
      setAdding(false);
      tables.reload();
    } catch (e) {
      setError(e.friendlyMessage);
    } finally {
      setBusy(false);
    }
  }
  async function removeTable(t) {
    if (!confirm(`Delete table ${t.label}?`)) return;
    setError(null);
    try {
      await http.del(`/dining-tables/${t.id}`);
      tables.reload();
    } catch (e) {
      setError(e.friendlyMessage);
    }
  }

  return (
    <div className="card">
      <div className="flex between items-center">
        <div>
          <h3 style={{ margin: 0 }}>Tables &amp; who serves them</h3>
          <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
            Assign a waitress to each table. New dine-in orders on that table are stamped with her name.
          </div>
        </div>
        {!adding && <button className="btn primary" onClick={() => setAdding(true)}>+ New table</button>}
      </div>

      <Alert>{error}</Alert>

      {adding && (
        <div className="inline" style={{ marginTop: 12, alignItems: 'flex-end' }}>
          <Field label="Table label">
            <input autoFocus value={newLabel} placeholder="e.g. T1" onChange={(e) => setNewLabel(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addTable()} />
          </Field>
          <button className="btn primary" disabled={busy || !newLabel.trim()} onClick={addTable}>Add</button>
          <button className="btn" onClick={() => { setAdding(false); setNewLabel(''); }}>Cancel</button>
        </div>
      )}

      {tables.loading ? (
        <Spinner />
      ) : tables.data?.length ? (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table>
            <thead>
              <tr>
                <th>Table</th>
                <th>Assigned waitress</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {tables.data.map((t) => (
                <tr key={t.id}>
                  <td><strong>{t.label}</strong></td>
                  <td>
                    <select value={t.waiter_id || ''} onChange={(e) => assign(t.id, e.target.value)}>
                      <option value="">— nobody —</option>
                      {(staff.data || []).map((s) => (
                        <option key={s.id} value={s.id}>{s.full_name}</option>
                      ))}
                    </select>
                  </td>
                  <td className="right">
                    <button className="btn sm danger" onClick={() => removeTable(t)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No tables yet.</Empty>
      )}
    </div>
  );
}
