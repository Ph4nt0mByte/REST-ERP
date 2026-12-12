import { useMemo, useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Empty, Modal, Field } from '../components/ui';
import PackagingUsageModal from '../components/PackagingUsageModal';
import LowStockBanner from '../components/LowStockBanner';
import { money, num } from '../lib/format';
import { useAuth } from '../context/AuthContext';

const UNITS = ['kg', 'g', 'l', 'ml', 'pcs'];

// Stock items are split by type. Food ingredients are listed on their own,
// then takeaway packaging (a burger box is a box, not an ingredient), then the
// rest. The order here is the order the sections appear on the page.
const KIND_ORDER = ['ingredient', 'packaging', 'drink', 'other'];
const KIND_LABELS = {
  ingredient: 'Food ingredients',
  packaging: 'Takeaway packaging',
  drink: 'Drinks',
  other: 'Tools / other',
};

// Friendlier labels for the type picker when creating an item.
const KIND_OPTIONS = [
  { value: 'ingredient', label: 'Food ingredient' },
  { value: 'packaging', label: 'Takeaway packaging / box' },
  { value: 'drink', label: 'Drink' },
  { value: 'other', label: 'Restaurant tool / other' },
];

// Manual ledger moves. Stock is storage: it is ADDED only by purchases, with a
// one-time opening balance and item returns the only by-hand additions. The
// direction is fixed per type, so the user always types a positive quantity.
const MOVE_OPTIONS = [
  { value: 'opening', label: 'Opening balance (add)', dir: 1 },
  { value: 'return_to_stock', label: 'Return into stock (add)', dir: 1 },
  { value: 'waste', label: 'Waste (remove)', dir: -1 },
  { value: 'return_to_supplier', label: 'Return to supplier (remove)', dir: -1 },
];

export default function Stock() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const items = useFetch('/stock-items?limit=300', []);
  const [editing, setEditing] = useState(null);
  const [moving, setMoving] = useState(null); // stock item to adjust
  const [assigning, setAssigning] = useState(null); // packaging item to assign to dishes

  // Group items by kind, keeping the section order above.
  const groups = useMemo(() => {
    const by = Object.fromEntries(KIND_ORDER.map((k) => [k, []]));
    for (const i of items.data || []) (by[i.kind] || (by.other ??= [])).push(i);
    return KIND_ORDER.map((k) => ({ kind: k, label: KIND_LABELS[k], rows: by[k] || [] }))
      .filter((g) => g.rows.length);
  }, [items.data]);

  return (
    <>
      <LowStockBanner />
      <div className="card">
        <div className="flex between items-center">
          <div>
            <h3 style={{ margin: 0 }}>Stock items</h3>
            <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
              Storage only. Quantities go up through purchases; here you record waste, returns and
              the one-time opening balance.
            </div>
          </div>
          <button className="btn primary" onClick={() => setEditing({})}>+ New item</button>
        </div>
      </div>

      {items.loading ? (
        <div className="card"><Spinner /></div>
      ) : items.error ? (
        <div className="card"><Alert>{items.error}</Alert></div>
      ) : groups.length ? (
        groups.map((g) => (
          <div className="card" key={g.kind}>
            <h3 style={{ marginTop: 0 }}>
              {g.label} <span className="muted" style={{ fontWeight: 400 }}>· {g.rows.length}</span>
            </h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th className="num">In stock</th>
                    <th className="num">Min</th>
                    <th className="num">Avg cost</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((i) => {
                    const low = Number(i.current_qty) <= Number(i.min_qty);
                    return (
                      <tr key={i.id}>
                        <td>{i.name}</td>
                        <td className="num" style={low ? { color: 'var(--red)', fontWeight: 600 } : {}}>
                          {num(i.current_qty)} {i.unit_code}
                        </td>
                        <td className="num">{num(i.min_qty)}</td>
                        <td className="num">{money(i.avg_unit_cost, currency)}</td>
                        <td className="right">
                          <div className="btn-row" style={{ justifyContent: 'flex-end' }}>
                            {g.kind === 'packaging' && (
                              <button className="btn sm" onClick={() => setAssigning(i)}>Used by</button>
                            )}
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
          </div>
        ))
      ) : (
        <div className="card"><Empty>No stock items yet.</Empty></div>
      )}

      {editing && (
        <ItemModal item={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); items.reload(); }} />
      )}
      {moving && (
        <MoveModal item={moving} onClose={() => setMoving(null)} onSaved={() => { setMoving(null); items.reload(); }} />
      )}
      {assigning && (
        <PackagingUsageModal item={assigning} onClose={() => setAssigning(null)} onSaved={() => setAssigning(null)} />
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
        <Field label="Type">
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            {KIND_OPTIONS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
        </Field>
        <Field label="Unit">
          <select value={form.unit_code} disabled={!isNew} onChange={(e) => setForm({ ...form, unit_code: e.target.value })}>
            {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </Field>
        <Field label="Min qty"><input type="number" value={form.min_qty} onChange={(e) => setForm({ ...form, min_qty: e.target.value })} /></Field>
      </div>
      {isNew ? (
        <div className="muted">New items start at 0 in stock. Record a purchase (or an opening balance) to add quantity.</div>
      ) : (
        <div className="muted">Quantities change through purchases, sales and adjustments — not here.</div>
      )}
    </Modal>
  );
}

function MoveModal({ item, onClose, onSaved }) {
  const [form, setForm] = useState({ movement: 'waste', qty: '', reason: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const opt = MOVE_OPTIONS.find((o) => o.value === form.movement);
  const adds = opt.dir > 0;

  async function save() {
    setError(null);
    setBusy(true);
    try {
      // The type decides the direction; the user types a plain positive amount.
      const qty = Math.abs(Number(form.qty)) * opt.dir;
      await http.post('/stock-movements', {
        stock_item_id: item.id,
        movement: form.movement,
        qty,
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
      <Field label="What happened">
        <select value={form.movement} onChange={(e) => setForm({ ...form, movement: e.target.value })}>
          {MOVE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Field>
      <Field label={`Quantity (in ${item.unit_code})`}>
        <input type="number" min="0" step="0.001" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} />
      </Field>
      <div className="muted" style={{ fontSize: 12, marginTop: -4 }}>
        {adds ? 'Added to stock.' : 'Removed from stock.'} Enter a positive amount — the type above
        decides the direction.
      </div>
      <Field label="Reason (optional)">
        <input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
      </Field>
    </Modal>
  );
}
