import { useMemo, useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Empty, Badge, Modal, Field } from '../components/ui';
import { money, num, date } from '../lib/format';
import { useAuth } from '../context/AuthContext';

const UNITS = ['kg', 'g', 'l', 'ml', 'pcs'];

// Items are offered grouped by type so it is clear whether you are buying a
// food ingredient or a box / tool.
const KIND_ORDER = ['ingredient', 'packaging', 'drink', 'other'];
const KIND_LABELS = {
  ingredient: 'Food ingredients',
  packaging: 'Takeaway packaging',
  drink: 'Drinks',
  other: 'Tools / other',
};

export default function Purchases() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const list = useFetch('/purchases?limit=100', []);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);

  async function post(id) {
    setError(null);
    setBusyId(id);
    try {
      await http.post(`/purchases/${id}/post`);
      list.reload();
    } catch (e) {
      setError(e.friendlyMessage);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <div className="card">
        <div className="flex between items-center" style={{ marginBottom: 16 }}>
          <h3 style={{ margin: 0 }}>Purchases</h3>
          <button className="btn primary" onClick={() => setCreating(true)}>+ New purchase</button>
        </div>
        <Alert>{error}</Alert>

        {list.loading ? (
          <Spinner />
        ) : list.data?.length ? (
          <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Invoice</th>
                <th className="num">Total</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((p) => (
                <tr key={p.id}>
                  <td>{date(p.purchase_date)}</td>
                  <td className="muted">{p.invoice_no || '—'}</td>
                  <td className="num">{money(p.total, currency)}</td>
                  <td>{p.is_posted ? <Badge status="completed" /> : <span className="badge open">draft</span>}</td>
                  <td className="right">
                    {!p.is_posted && (
                      <button className="btn sm success" disabled={busyId === p.id} onClick={() => post(p.id)}>
                        {busyId === p.id ? 'Posting…' : 'Post to stock'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        ) : (
          <Empty>No purchases yet.</Empty>
        )}
      </div>

      {creating && (
        <NewPurchaseModal
          currency={currency}
          onClose={() => setCreating(false)}
          onCreated={() => { setCreating(false); list.reload(); }}
        />
      )}
    </>
  );
}

const EMPTY_LINE = { stock_item_id: '', qty: '', unit_code: 'pcs', unit_price: '' };

function NewPurchaseModal({ onClose, onCreated, currency }) {
  const stock = useFetch('/stock-items?limit=300&is_active=true', []);
  const suppliers = useFetch('/suppliers', []);
  const units = useFetch('/units', []);
  const [head, setHead] = useState({ supplier_id: '', invoice_no: '' });
  const [lines, setLines] = useState([{ ...EMPTY_LINE }]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const stockMap = useMemo(
    () => Object.fromEntries((stock.data || []).map((s) => [s.id, s])),
    [stock.data]
  );
  const unitMap = useMemo(
    () => Object.fromEntries((units.data || []).map((u) => [u.code, u])),
    [units.data]
  );
  // Stock items grouped by type for the picker (food ingredients, then boxes…).
  const itemGroups = useMemo(() => {
    const by = Object.fromEntries(KIND_ORDER.map((k) => [k, []]));
    for (const s of stock.data || []) (by[s.kind] || by.other).push(s);
    return KIND_ORDER.map((k) => ({ kind: k, label: KIND_LABELS[k], rows: by[k] || [] }))
      .filter((g) => g.rows.length);
  }, [stock.data]);

  // Only units that share the stock item's base unit — so posting always
  // converts cleanly into the store's unit (e.g. kg item ← buy in g or kg).
  function unitsFor(itemId) {
    const si = stockMap[itemId];
    const base = si && unitMap[si.unit_code]?.base_code;
    if (!base) return UNITS;
    return (units.data || []).filter((u) => u.base_code === base).map((u) => u.code);
  }

  function setLine(i, patch) {
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }
  // Picking an item defaults the unit to how that item is stored.
  function pickItem(i, itemId) {
    const si = stockMap[itemId];
    setLine(i, { stock_item_id: itemId, unit_code: si?.unit_code || 'pcs' });
  }
  const addLine = () => setLines((ls) => [...ls, { ...EMPTY_LINE }]);
  const removeLine = (i) => setLines((ls) => (ls.length === 1 ? ls : ls.filter((_, idx) => idx !== i)));

  const lineTotal = (l) => (Number(l.qty) || 0) * (Number(l.unit_price) || 0);
  const total = lines.reduce((s, l) => s + lineTotal(l), 0);
  const valid =
    lines.length > 0 &&
    lines.every((l) => l.stock_item_id && Number(l.qty) > 0 && l.unit_price !== '' && Number(l.unit_price) >= 0);

  async function save(thenPost) {
    setError(null);
    setBusy(true);
    try {
      const created = await http.post('/purchases', {
        supplier_id: head.supplier_id || null,
        invoice_no: head.invoice_no || null,
        lines: lines.map((l) => ({
          stock_item_id: l.stock_item_id,
          qty: Number(l.qty),
          unit_code: l.unit_code,
          unit_price: Number(l.unit_price),
        })),
      });
      if (thenPost) await http.post(`/purchases/${created.id}/post`);
      onCreated();
    } catch (e) {
      setError(e.friendlyMessage);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="New purchase"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={busy || !valid} onClick={() => save(false)}>
            {busy ? 'Saving…' : 'Save as draft'}
          </button>
          <button className="btn primary" disabled={busy || !valid} onClick={() => save(true)}>
            {busy ? 'Saving…' : `Add to store · ${money(total, currency)}`}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>

      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
        Record what you bought. “Add to store” puts the quantities into stock and updates each
        ingredient’s average cost. “Save as draft” keeps it for later without touching stock.
      </p>

      <div className="inline">
        <Field label="Supplier (optional)">
          <select value={head.supplier_id} onChange={(e) => setHead({ ...head, supplier_id: e.target.value })}>
            <option value="">—</option>
            {suppliers.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Invoice # (optional)">
          <input value={head.invoice_no} onChange={(e) => setHead({ ...head, invoice_no: e.target.value })} />
        </Field>
      </div>

      <label style={{ display: 'block', fontWeight: 600, margin: '6px 0 8px' }}>Items bought</label>

      {stock.loading ? (
        <Spinner />
      ) : (stock.data || []).length === 0 ? (
        <Alert kind="warn">No stock items yet. Add an ingredient under Stock or Menu first.</Alert>
      ) : (
        lines.map((l, i) => {
          const si = stockMap[l.stock_item_id];
          return (
            <div key={i} className="pline">
              <div className="pline-head">
                <select value={l.stock_item_id} onChange={(e) => pickItem(i, e.target.value)}>
                  <option value="">Select item…</option>
                  {itemGroups.map((g) => (
                    <optgroup key={g.kind} label={g.label}>
                      {g.rows.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} — {num(s.current_qty)} {s.unit_code} in stock
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <button
                  className="btn sm"
                  onClick={() => removeLine(i)}
                  disabled={lines.length === 1}
                  title="Remove line"
                >
                  ✕
                </button>
              </div>
              <div className="inline" style={{ marginTop: 8 }}>
                <Field label="Quantity">
                  <input
                    type="number" min="0" step="0.001" placeholder="0"
                    value={l.qty}
                    onChange={(e) => setLine(i, { qty: e.target.value })}
                  />
                </Field>
                <Field label="Unit">
                  <select value={l.unit_code} onChange={(e) => setLine(i, { unit_code: e.target.value })}>
                    {unitsFor(l.stock_item_id).map((u) => <option key={u} value={u}>{u}</option>)}
                  </select>
                </Field>
                <Field label={`Price / ${l.unit_code}`}>
                  <input
                    type="number" min="0" step="0.01" placeholder="0.00"
                    value={l.unit_price}
                    onChange={(e) => setLine(i, { unit_price: e.target.value })}
                  />
                </Field>
                <div className="pline-total">
                  <div className="muted" style={{ fontSize: 12 }}>Line total</div>
                  <div style={{ fontWeight: 700 }}>{money(lineTotal(l), currency)}</div>
                </div>
              </div>
              {si && (
                <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
                  Stored in {si.unit_code}. Buying in {l.unit_code} will be converted automatically.
                </div>
              )}
            </div>
          );
        })
      )}

      <div className="flex between items-center" style={{ marginTop: 12 }}>
        <button className="btn sm" onClick={addLine}>+ Add another item</button>
        <div style={{ fontWeight: 700 }}>Total · {money(total, currency)}</div>
      </div>
    </Modal>
  );
}
