import { useMemo, useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Empty, Badge, Modal, Field } from '../components/ui';
import PackagingUsageModal from '../components/PackagingUsageModal';
import { money, date } from '../lib/format';
import { useAuth } from '../context/AuthContext';

// Items are offered grouped by type so it is clear whether you are buying a
// food ingredient or a box / tool.
const KIND_ORDER = ['ingredient', 'packaging', 'drink', 'other'];
const KIND_LABELS = {
  ingredient: 'Food ingredients',
  packaging: 'Takeaway packaging',
  drink: 'Drinks',
  other: 'Tools / other',
};

// Friendly type labels when creating a brand-new item inside a purchase.
const KIND_OPTIONS = [
  { value: 'ingredient', label: 'Food ingredient' },
  { value: 'packaging', label: 'Takeaway packaging / box' },
  { value: 'drink', label: 'Drink' },
  { value: 'other', label: 'Restaurant tool / other' },
];

const UNIT_FALLBACK = ['kg', 'g', 'l', 'ml', 'pcs'];

export default function Purchases() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const list = useFetch('/purchases?limit=100', []);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);
  // New takeaway kits just created → ask which dishes use each one, in turn.
  const [assignQueue, setAssignQueue] = useState([]);

  function handleCreated(newPackaging) {
    setCreating(false);
    list.reload();
    if (newPackaging?.length) setAssignQueue(newPackaging);
  }
  const nextAssign = () => setAssignQueue((q) => q.slice(1));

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
                        {busyId === p.id ? 'Posting…' : 'Add to stock'}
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
          onCreated={handleCreated}
        />
      )}

      {assignQueue.length > 0 && (
        <PackagingUsageModal
          key={assignQueue[0].id}
          item={assignQueue[0]}
          intro={`Which dishes use “${assignQueue[0].name}” for takeaway? You can change this later under Stock.`}
          onClose={nextAssign}
          onSaved={nextAssign}
        />
      )}
    </>
  );
}

const EMPTY_LINE = { stock_item_id: '', newName: '', kind: 'ingredient', qty: '', unit_code: 'pcs', unit_price: '' };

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

  const allUnits = useMemo(() => {
    const codes = (units.data || []).map((u) => u.code);
    return codes.length ? codes : UNIT_FALLBACK;
  }, [units.data]);

  // Units a line may use. A new item can use any unit (that becomes how it is
  // stored); for an existing item, only units sharing its base unit so posting
  // converts cleanly (e.g. a kg item ← buy in g or kg).
  function unitsForLine(l) {
    if (l.stock_item_id === '__new__') return allUnits;
    const si = stockMap[l.stock_item_id];
    const base = si && unitMap[si.unit_code]?.base_code;
    if (!base) return allUnits;
    return (units.data || []).filter((u) => u.base_code === base).map((u) => u.code);
  }

  function setLine(i, patch) {
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }
  // Picking an item defaults the unit to how that item is stored. Choosing
  // "New item…" switches the line into create mode.
  function pickItem(i, value) {
    if (value === '__new__') {
      setLine(i, { stock_item_id: '__new__', newName: '', kind: 'ingredient', unit_code: 'pcs' });
      return;
    }
    const si = stockMap[value];
    setLine(i, { stock_item_id: value, unit_code: si?.unit_code || 'pcs' });
  }
  const addLine = () => setLines((ls) => [...ls, { ...EMPTY_LINE }]);
  const removeLine = (i) => setLines((ls) => (ls.length === 1 ? ls : ls.filter((_, idx) => idx !== i)));

  const lineTotal = (l) => (Number(l.qty) || 0) * (Number(l.unit_price) || 0);
  const total = lines.reduce((s, l) => s + lineTotal(l), 0);
  const lineValid = (l) => {
    const hasItem =
      l.stock_item_id === '__new__' ? l.newName.trim() !== '' : l.stock_item_id !== '';
    return hasItem && Number(l.qty) > 0 && l.unit_price !== '' && Number(l.unit_price) >= 0;
  };
  const valid = lines.length > 0 && lines.every(lineValid);

  async function save(thenPost) {
    setError(null);
    setBusy(true);
    try {
      // Create any brand-new items first, reusing one by name if it already
      // exists (a first-time user often types a name that is already there, or
      // the same new name on two lines).
      const createdByName = new Map();
      const newPackaging = []; // brand-new takeaway kits → ask which dishes use them
      const resolved = [];
      for (const l of lines) {
        let stockItemId = l.stock_item_id;
        if (l.stock_item_id === '__new__') {
          const name = l.newName.trim();
          const key = name.toLowerCase();
          const existing = (stock.data || []).find((s) => s.name.trim().toLowerCase() === key);
          if (existing) stockItemId = existing.id;
          else if (createdByName.has(key)) stockItemId = createdByName.get(key);
          else {
            const kind = l.kind || 'ingredient';
            const made = await http.post('/stock-items', { name, unit_code: l.unit_code, kind });
            stockItemId = made.id;
            createdByName.set(key, made.id);
            if (kind === 'packaging') newPackaging.push({ id: made.id, name: made.name });
          }
        }
        resolved.push({
          stock_item_id: stockItemId,
          qty: Number(l.qty),
          unit_code: l.unit_code,
          unit_price: Number(l.unit_price),
        });
      }

      const created = await http.post('/purchases', {
        supplier_id: head.supplier_id || null,
        invoice_no: head.invoice_no || null,
        lines: resolved,
      });
      if (thenPost) await http.post(`/purchases/${created.id}/post`);
      onCreated(newPackaging);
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
            Save for later
          </button>
          <button className="btn primary" disabled={busy || !valid} onClick={() => save(true)}>
            {busy ? 'Saving…' : `Add to stock · ${money(total, currency)}`}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>

      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
        List what you bought, then <strong>Add to stock</strong> to update quantities and costs.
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

      <label style={{ display: 'block', fontWeight: 600, margin: '6px 0 8px' }}>What did you buy?</label>

      {stock.loading ? (
        <Spinner />
      ) : (
        <>
          {(stock.data || []).length === 0 && (
            <Alert kind="warn">
              No saved items yet — pick <strong>➕ New item…</strong> in the list below to create your first one as you buy it.
            </Alert>
          )}
          {lines.map((l, i) => {
            const isNew = l.stock_item_id === '__new__';
            const si = stockMap[l.stock_item_id];
            const differs = si && l.unit_code !== si.unit_code;
            const lt = lineTotal(l);
            return (
              <div key={i} className="pline">
                <div className="pline-top">
                  <span className="pline-no">Item {i + 1}</span>
                  <button
                    className="pline-x"
                    onClick={() => removeLine(i)}
                    disabled={lines.length === 1}
                    title="Remove item"
                    aria-label="Remove item"
                  >
                    ✕
                  </button>
                </div>

                {isNew ? (
                  <>
                    <input
                      autoFocus
                      placeholder="New item name — e.g. Burger Box"
                      value={l.newName}
                      onChange={(e) => setLine(i, { newName: e.target.value })}
                    />
                    <div className="new-item-row">
                      <div className="field" style={{ marginBottom: 0, flex: 1 }}>
                        <label>Type</label>
                        <select value={l.kind} onChange={(e) => setLine(i, { kind: e.target.value })}>
                          {KIND_OPTIONS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                        </select>
                      </div>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => setLine(i, { stock_item_id: '', newName: '' })}
                      >
                        ← Choose existing item
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="pick-row">
                    <select value={l.stock_item_id} onChange={(e) => pickItem(i, e.target.value)}>
                      <option value="">Select item…</option>
                      {itemGroups.map((g) => (
                        <optgroup key={g.kind} label={g.label}>
                          {g.rows.map((s) => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    <button type="button" className="btn" onClick={() => pickItem(i, '__new__')}>
                      + New
                    </button>
                  </div>
                )}

                <div className="buy-fields">
                  <Field label="Quantity">
                    <input
                      type="number" min="0" step="0.001" placeholder="0"
                      value={l.qty}
                      onChange={(e) => setLine(i, { qty: e.target.value })}
                    />
                  </Field>
                  <Field label="Unit">
                    <select value={l.unit_code} onChange={(e) => setLine(i, { unit_code: e.target.value })}>
                      {unitsForLine(l).map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </Field>
                  <div className="field price-field">
                    <label>Price / {l.unit_code}</label>
                    <input
                      type="number" min="0" step="0.01" placeholder="0.00"
                      value={l.unit_price}
                      onChange={(e) => setLine(i, { unit_price: e.target.value })}
                    />
                  </div>
                </div>

                {(lt > 0 || differs || isNew) && (
                  <div className="buy-foot">
                    <span className="muted">
                      {isNew && l.kind === 'packaging'
                        ? "New packaging — you'll choose which dishes use it next"
                        : isNew
                        ? 'New item — added to your stock list'
                        : differs
                        ? `Stored in ${si.unit_code} — converted automatically`
                        : ' '}
                    </span>
                    {lt > 0 && <span className="lt">{money(lt, currency)}</span>}
                  </div>
                )}
              </div>
            );
          })}

          <button className="add-line" onClick={addLine}>+ Add another item</button>

          <div className="buy-total">
            <span>Total</span>
            <span className="bt-amt">{money(total, currency)}</span>
          </div>
        </>
      )}
    </Modal>
  );
}
