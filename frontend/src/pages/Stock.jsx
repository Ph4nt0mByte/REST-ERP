import { useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Empty, Modal, Field } from '../components/ui';
import { money, num } from '../lib/format';
import { useAuth } from '../context/AuthContext';

const UNITS = ['kg', 'g', 'l', 'ml', 'pcs'];
const KINDS = ['ingredient', 'packaging', 'drink', 'other'];

export default function Stock() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const items = useFetch('/stock-items?limit=300', []);
  const [editing, setEditing] = useState(null);
  const [moving, setMoving] = useState(null); // stock item to adjust

  return (
    <>
      <div className="card">
        <div className="flex between items-center" style={{ marginBottom: 16 }}>
          <h3 style={{ margin: 0 }}>Stock items</h3>
          <button className="btn primary" onClick={() => setEditing({})}>+ New item</button>
        </div>

        {items.loading ? (
          <Spinner />
        ) : items.error ? (
          <Alert>{items.error}</Alert>
        ) : items.data?.length ? (
          <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Kind</th>
                <th className="num">In stock</th>
                <th className="num">Min</th>
                <th className="num">Avg cost</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.data.map((i) => {
                const low = Number(i.current_qty) <= Number(i.min_qty);
                return (
                  <tr key={i.id}>
                    <td>{i.name}</td>
                    <td className="muted">{i.kind}</td>
                    <td className="num" style={low ? { color: 'var(--red)', fontWeight: 600 } : {}}>
                      {num(i.current_qty)} {i.unit_code}
                    </td>
                    <td className="num">{num(i.min_qty)}</td>
                    <td className="num">{money(i.avg_unit_cost, currency)}</td>
                    <td className="right">
                      <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
                        <button className="btn sm" onClick={() => setMoving(i)}>Adjust</button>
                        <button className="btn sm" onClick={() => setEditing(i)}>Edit</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        ) : (
          <Empty>No stock items yet.</Empty>
        )}
      </div>

      {editing && (
        <ItemModal item={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); items.reload(); }} />
      )}
      {moving && (
        <MoveModal item={moving} onClose={() => setMoving(null)} onSaved={() => { setMoving(null); items.reload(); }} />
      )}
    </>
  );
}

function ItemModal({ item, onClose, onSaved }) {
  const isNew = !item.id;
  const [form, setForm] = useState({
    name: item.name || '',
    kind: item.kind || 'ingredient',
    unit_code: item.unit_code || 'pcs',
    min_qty: item.min_qty ?? 0,
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setError(null);
    setBusy(true);
    try {
      if (isNew) await http.post('/stock-items', form);
      else await http.patch(`/stock-items/${item.id}`, { name: form.name, kind: form.kind, min_qty: Number(form.min_qty) });
      onSaved();
    } catch (e) {
      setError(e.friendlyMessage);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={isNew ? 'New stock item' : 'Edit stock item'}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !form.name} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <Field label="Name"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
      <div className="inline">
        <Field label="Kind">
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </Field>
        <Field label="Unit">
          <select value={form.unit_code} disabled={!isNew} onChange={(e) => setForm({ ...form, unit_code: e.target.value })}>
            {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </Field>
        <Field label="Min qty"><input type="number" value={form.min_qty} onChange={(e) => setForm({ ...form, min_qty: e.target.value })} /></Field>
      </div>
      {!isNew && <div className="muted">Quantities change through purchases, sales and adjustments — not here.</div>}
    </Modal>
  );
}

function MoveModal({ item, onClose, onSaved }) {
  const [form, setForm] = useState({ movement: 'opening', qty: '', reason: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setError(null);
    setBusy(true);
    try {
      await http.post('/stock-movements', {
        stock_item_id: item.id,
        movement: form.movement,
        qty: Number(form.qty),
        reason: form.reason || undefined,
      });
      onSaved();
    } catch (e) {
      setError(e.friendlyMessage);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Adjust stock · ${item.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !form.qty} onClick={save}>{busy ? 'Saving…' : 'Record'}</button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <Field label="Type">
        <select value={form.movement} onChange={(e) => setForm({ ...form, movement: e.target.value })}>
          <option value="opening">Opening balance (+)</option>
          <option value="waste">Waste (use negative qty)</option>
          <option value="manual_adjust">Manual adjustment (+/-)</option>
          <option value="return_to_supplier">Return to supplier (use negative qty)</option>
        </select>
      </Field>
      <Field label={`Quantity (in ${item.unit_code}) — use a negative number to remove`}>
        <input type="number" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} />
      </Field>
      <Field label="Reason (optional)">
        <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
      </Field>
    </Modal>
  );
}
