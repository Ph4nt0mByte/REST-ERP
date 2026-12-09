import { useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Empty, Modal, Field } from '../components/ui';
import { money } from '../lib/format';
import { useAuth } from '../context/AuthContext';

export default function Menu() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const items = useFetch('/menu-items?limit=200', []);
  const categories = useFetch('/menu-categories', []);
  const [editing, setEditing] = useState(null); // item or {} for new

  const catName = (id) => categories.data?.find((c) => c.id === id)?.name || '—';

  return (
    <>
      <div className="card">
        <div className="flex between items-center" style={{ marginBottom: 16 }}>
          <h3 style={{ margin: 0 }}>Menu items</h3>
          <button className="btn primary" onClick={() => setEditing({})}>+ New item</button>
        </div>

        {items.loading ? (
          <Spinner />
        ) : items.error ? (
          <Alert>{items.error}</Alert>
        ) : items.data?.length ? (
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Category</th>
                <th className="num">Price</th>
                <th className="num">Takeaway</th>
                <th>Available</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.data.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td className="muted">{catName(m.category_id)}</td>
                  <td className="num">{money(m.price, currency)}</td>
                  <td className="num">{m.takeaway_price != null ? money(m.takeaway_price, currency) : '—'}</td>
                  <td>{m.is_available ? 'Yes' : 'No'}</td>
                  <td className="right">
                    <button className="btn sm" onClick={() => setEditing(m)}>Edit</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>No menu items yet.</Empty>
        )}
      </div>

      {editing && (
        <ItemModal
          item={editing}
          categories={categories.data || []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            items.reload();
          }}
        />
      )}
    </>
  );
}

function ItemModal({ item, categories, onClose, onSaved }) {
  const isNew = !item.id;
  const [form, setForm] = useState({
    name: item.name || '',
    category_id: item.category_id || '',
    price: item.price ?? '',
    takeaway_price: item.takeaway_price ?? '',
    is_available: item.is_available ?? true,
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setError(null);
    setBusy(true);
    const payload = {
      name: form.name,
      category_id: form.category_id || null,
      price: Number(form.price),
      takeaway_price: form.takeaway_price === '' ? null : Number(form.takeaway_price),
      is_available: form.is_available,
    };
    try {
      if (isNew) await http.post('/menu-items', payload);
      else await http.patch(`/menu-items/${item.id}`, payload);
      onSaved();
    } catch (e) {
      setError(e.friendlyMessage);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={isNew ? 'New menu item' : 'Edit menu item'}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !form.name || form.price === ''} onClick={save}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <Field label="Name">
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </Field>
      <Field label="Category">
        <select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}>
          <option value="">—</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </Field>
      <div className="inline">
        <Field label="Price"><input type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></Field>
        <Field label="Takeaway price (optional)"><input type="number" value={form.takeaway_price} onChange={(e) => setForm({ ...form, takeaway_price: e.target.value })} /></Field>
      </div>
      <label className="flex items-center gap" style={{ fontWeight: 600 }}>
        <input type="checkbox" style={{ width: 'auto' }} checked={form.is_available} onChange={(e) => setForm({ ...form, is_available: e.target.checked })} />
        Available
      </label>
    </Modal>
  );
}
