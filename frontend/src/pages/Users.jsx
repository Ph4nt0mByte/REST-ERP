import { useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Empty, Modal, Field } from '../components/ui';
import { useAuth } from '../context/AuthContext';

// Roles an owner can hand out as a login here. For now a cashier has the same
// access as the owner (we'll narrow it later). Waitresses do NOT log in — they
// are staff records (below) you pick as the server when taking an order.
const LOGIN_ROLES = [
  { value: 'cashier', label: 'Cashier' },
  { value: 'manager', label: 'Manager' },
];

export default function Users() {
  return (
    <>
      <Logins />
      <Waitresses />
    </>
  );
}

/* ------------------------------ Users ----------------------------- */
function Logins() {
  const { user } = useAuth();
  const members = useFetch('/restaurant/members', []);
  const [adding, setAdding] = useState(false);
  const [pwFor, setPwFor] = useState(null); // member whose password we're resetting
  const [changingMine, setChangingMine] = useState(false);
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
          <h3 style={{ margin: 0 }}>Users &amp; access</h3>
          <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
            People who can sign in. Create a cashier — for now they see everything, like you.
          </div>
        </div>
        <button className="btn primary" onClick={() => setAdding(true)}>+ New user</button>
      </div>

      <Alert>{error}</Alert>

      {members.loading ? (
        <Spinner />
      ) : members.data?.length ? (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="stack">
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
                    <td data-label="Name">{m.full_name}{isMe && <span className="muted"> (you)</span>}</td>
                    <td data-label="Email / phone" className="muted">{m.email || m.phone || '—'}</td>
                    <td data-label="Role">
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
                      <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
                        {isMe ? (
                          <button className="btn sm" onClick={() => setChangingMine(true)}>
                            Change password
                          </button>
                        ) : (
                          <button className="btn sm" onClick={() => setPwFor(m)}>
                            Set password
                          </button>
                        )}
                        {!isOwner && !isMe && (
                          <button className="btn sm danger" onClick={() => remove(m.user_id)}>Remove</button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No users yet.</Empty>
      )}

      {adding && (
        <NewLoginModal onClose={() => setAdding(false)} onSaved={() => { setAdding(false); members.reload(); }} />
      )}
      {pwFor && (
        <SetPasswordModal member={pwFor} onClose={() => setPwFor(null)} onSaved={() => setPwFor(null)} />
      )}
      {changingMine && (
        <ChangeMyPasswordModal onClose={() => setChangingMine(false)} onSaved={() => setChangingMine(false)} />
      )}
    </div>
  );
}

// Owner/manager sets a new password for another login (e.g. a cashier who
// forgot theirs). No current password needed — this is an admin-style reset.
function SetPasswordModal({ member, onClose, onSaved }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setError(null);
    setBusy(true);
    try {
      await http.post(`/restaurant/members/${member.user_id}/reset-password`, { password });
      onSaved();
    } catch (e) {
      setError(e.friendlyMessage);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Set password — ${member.full_name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || password.length < 6} onClick={save}>
            {busy ? 'Saving…' : 'Set password'}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <Field label="New password">
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={6}
          autoFocus
        />
      </Field>
      <div className="muted" style={{ fontSize: 12 }}>
        They'll sign in with their email or phone and this new password. At least 6 characters.
      </div>
    </Modal>
  );
}

// The signed-in user changes their own password (requires current password).
function ChangeMyPasswordModal({ onClose, onSaved }) {
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const valid = form.current && form.next.length >= 6 && form.next === form.confirm;

  async function save() {
    setError(null);
    setBusy(true);
    try {
      await http.post('/auth/change-password', {
        current_password: form.current,
        new_password: form.next,
      });
      setDone(true);
      setTimeout(onSaved, 900);
    } catch (e) {
      setError(e.friendlyMessage);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Change my password"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || done || !valid} onClick={save}>
            {done ? 'Saved ✓' : busy ? 'Saving…' : 'Change password'}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <Field label="Current password">
        <input
          type="password"
          value={form.current}
          onChange={(e) => setForm({ ...form, current: e.target.value })}
          autoFocus
        />
      </Field>
      <Field label="New password">
        <input
          type="password"
          value={form.next}
          onChange={(e) => setForm({ ...form, next: e.target.value })}
          minLength={6}
        />
      </Field>
      <Field label="Confirm new password">
        <input
          type="password"
          value={form.confirm}
          onChange={(e) => setForm({ ...form, confirm: e.target.value })}
          minLength={6}
        />
      </Field>
      {form.confirm && form.next !== form.confirm && (
        <div className="muted" style={{ fontSize: 12, color: 'var(--danger, #c0392b)' }}>
          The new passwords don't match.
        </div>
      )}
    </Modal>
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
      title="New user"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !valid} onClick={save}>
            {busy ? 'Saving…' : 'Create user'}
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
            Register the people who serve tables. They don't log in — pick them as the server
            when you take an order.
          </div>
        </div>
        <button className="btn primary" onClick={() => setEditing({})}>+ New waitress</button>
      </div>

      <Alert>{error}</Alert>

      {staff.loading ? (
        <Spinner />
      ) : staff.data?.length ? (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="stack">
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
                  <td data-label="Name">{s.full_name}</td>
                  <td data-label="Position" className="muted">{s.position || 'Waiter'}</td>
                  <td data-label="Phone" className="muted">{s.phone || '—'}</td>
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
