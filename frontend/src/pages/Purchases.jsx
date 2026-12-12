import { useMemo, useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Empty, Badge, Modal, Field } from '../components/ui';
import PackagingUsageModal from '../components/PackagingUsageModal';
import { money, date, num } from '../lib/format';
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

// Food = ingredients + drinks; non-food = packaging + tools/other. A purchase
// shows under a tab when it has any spend of that kind (a mixed invoice shows
// in both).
const TABS = [
  { key: 'all', label: 'All' },
  { key: 'food', label: 'Food items' },
  { key: 'nonfood', label: 'Non-food items' },
];

export default function Purchases() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const list = useFetch('/purchases?limit=200', []);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('all');
  const [detailId, setDetailId] = useState(null);
  // New takeaway kits just created → ask which dishes use each one, in turn.
  const [assignQueue, setAssignQueue] = useState([]);

  function handleCreated(newPackaging) {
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

  const rows = useMemo(() => {
    const all = list.data || [];
    if (tab === 'food') return all.filter((p) => Number(p.food_total) > 0);
    if (tab === 'nonfood') return all.filter((p) => Number(p.nonfood_total) > 0);
    return all;
  }, [list.data, tab]);

  return (
    <>
      {/* Register a purchase — inline on the page (full width, no modal) */}
      <PurchaseForm currency={currency} onCreated={handleCreated} />

      {/* History of all purchases */}
      <div className="card">
        <div className="flex between items-center" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>Purchase history</h3>
          <div className="range-tabs" style={{ margin: 0 }}>
            {TABS.map((t) => (
              <button
                key={t.key}
                className={`range-tab${tab === t.key ? ' active' : ''}`}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <Alert>{error}</Alert>

        {list.loading ? (
          <Spinner />
        ) : rows.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Invoice</th>
                  <th className="num">Food</th>
                  <th className="num">Non-food</th>
                  <th className="num">Total</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => setDetailId(p.id)}>
                    <td>{date(p.purchase_date)}</td>
                    <td className="muted">{p.invoice_no || '—'}</td>
                    <td className="num">{Number(p.food_total) > 0 ? money(p.food_total, currency) : '—'}</td>
                    <td className="num">{Number(p.nonfood_total) > 0 ? money(p.nonfood_total, currency) : '—'}</td>
                    <td className="num">{money(p.total, currency)}</td>
                    <td>{p.is_posted ? <Badge status="completed" /> : <span className="badge open">draft</span>}</td>
                    <td className="right" onClick={(e) => e.stopPropagation()}>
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
          <Empty>{tab === 'all' ? 'No purchases yet.' : `No ${tab === 'food' ? 'food' : 'non-food'} purchases yet.`}</Empty>
        )}
      </div>

      {detailId && (
        <PurchaseDetailModal id={detailId} currency={currency} onClose={() => setDetailId(null)} />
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

// Inline, full-width form to register a purchase. Lives on the page (not a
// modal) so there's room for a clear item-by-item table.
function PurchaseForm({ currency, onCreated }) {
  const stock = useFetch('/stock-items?limit=300&is_active=true', []);
  const suppliers = useFetch('/suppliers', []);
  const units = useFetch('/units', []);
  const [head, setHead] = useState({ supplier_id: '', invoice_no: '', purchase_date: '' });
  const [lines, setLines] = useState([{ ...EMPTY_LINE }]);
  const [error, setError] = useState(null);
  const [okMsg, setOkMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  // Inline "new supplier" so one can be created on the spot and reused later.
  const [supMode, setSupMode] = useState('pick'); // 'pick' | 'add'
  const [newSup, setNewSup] = useState({ name: '', phone: '' });

  async function addSupplier() {
    const name = newSup.name.trim();
    if (!name) return;
    setError(null);
    try {
      const made = await http.post('/suppliers', { name, phone: newSup.phone || null });
      await suppliers.reload();
      setHead((h) => ({ ...h, supplier_id: made.id }));
      setNewSup({ name: '', phone: '' });
      setSupMode('pick');
    } catch (e) {
      setError(e.friendlyMessage);
    }
  }

  const stockMap = useMemo(
    () => Object.fromEntries((stock.data || []).map((s) => [s.id, s])),
    [stock.data]
  );
  const unitMap = useMemo(
    () => Object.fromEntries((units.data || []).map((u) => [u.code, u])),
    [units.data]
  );
  // Items to restock (at/below their minimum, most-urgent first) are pulled into
  // a group at the top so they're the first thing you buy; the rest follow,
  // grouped by type.
  const itemGroups = useMemo(() => {
    const all = stock.data || [];
    const low = all
      .filter((s) => Number(s.current_qty) <= Number(s.min_qty))
      .sort((a, b) => Number(a.current_qty) - Number(b.current_qty));
    const lowIds = new Set(low.map((s) => s.id));

    const by = Object.fromEntries(KIND_ORDER.map((k) => [k, []]));
    for (const s of all) {
      if (lowIds.has(s.id)) continue; // already shown in the restock group
      (by[s.kind] || by.other).push(s);
    }
    const rest = KIND_ORDER.map((k) => ({ kind: k, label: KIND_LABELS[k], rows: by[k] || [] }))
      .filter((g) => g.rows.length);

    return low.length
      ? [{ kind: '__low__', label: '⚠ Low / out — restock first', rows: low }, ...rest]
      : rest;
  }, [stock.data]);

  const allUnits = useMemo(() => {
    const codes = (units.data || []).map((u) => u.code);
    return codes.length ? codes : UNIT_FALLBACK;
  }, [units.data]);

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
    const hasItem = l.stock_item_id === '__new__' ? l.newName.trim() !== '' : l.stock_item_id !== '';
    return hasItem && Number(l.qty) > 0 && l.unit_price !== '' && Number(l.unit_price) >= 0;
  };
  const valid = lines.length > 0 && lines.every(lineValid);

  function reset() {
    setHead({ supplier_id: '', invoice_no: '', purchase_date: '' });
    setLines([{ ...EMPTY_LINE }]);
  }

  async function save(thenPost) {
    setError(null);
    setOkMsg(null);
    setBusy(true);
    try {
      const createdByName = new Map();
      const newPackaging = [];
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
        purchase_date: head.purchase_date || undefined,
        lines: resolved,
      });
      if (thenPost) await http.post(`/purchases/${created.id}/post`);
      stock.reload();
      reset();
      setOkMsg(thenPost ? 'Purchase added to stock.' : 'Purchase saved as a draft.');
      onCreated(newPackaging);
    } catch (e) {
      setError(e.friendlyMessage);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>Register a purchase</h3>
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
        List what you bought, then <strong>Add to stock</strong> to update quantities and average costs.
      </p>

      <Alert>{error}</Alert>
      {okMsg && <Alert kind="success">{okMsg}</Alert>}

      <div className="inline">
        <Field label="Supplier (optional)">
          {supMode === 'add' ? (
            <div className="pf-newitem">
              <input
                autoFocus
                placeholder="Supplier name"
                value={newSup.name}
                onChange={(e) => setNewSup({ ...newSup, name: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && addSupplier()}
              />
              <input
                placeholder="Phone (optional)"
                value={newSup.phone}
                onChange={(e) => setNewSup({ ...newSup, phone: e.target.value })}
              />
              <button type="button" className="btn sm primary" disabled={!newSup.name.trim()} onClick={addSupplier}>Save</button>
              <button type="button" className="btn sm" onClick={() => { setSupMode('pick'); setNewSup({ name: '', phone: '' }); }}>Cancel</button>
            </div>
          ) : (
            <div className="pf-pick">
              <select
                value={head.supplier_id}
                onChange={(e) =>
                  e.target.value === '__new__'
                    ? setSupMode('add')
                    : setHead({ ...head, supplier_id: e.target.value })
                }
              >
                <option value="">—</option>
                {suppliers.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                <option value="__new__">➕ New supplier…</option>
              </select>
            </div>
          )}
        </Field>
        <Field label="Invoice # (optional)">
          <input value={head.invoice_no} onChange={(e) => setHead({ ...head, invoice_no: e.target.value })} />
        </Field>
        <Field label="Date (optional)">
          <input type="date" value={head.purchase_date} onChange={(e) => setHead({ ...head, purchase_date: e.target.value })} />
        </Field>
      </div>

      <label style={{ display: 'block', fontWeight: 600, margin: '10px 0 8px' }}>What did you buy?</label>

      {stock.loading ? (
        <Spinner />
      ) : (
        <>
          {(stock.data || []).length === 0 && (
            <Alert kind="warn">
              No saved items yet — pick <strong>➕ New item…</strong> in a row below to create your first one as you buy it.
            </Alert>
          )}

          <div className="table-wrap">
            <table className="pf-table">
              <thead>
                <tr>
                  <th style={{ minWidth: 240 }}>Item</th>
                  <th className="num" style={{ width: 110 }}>Quantity</th>
                  <th style={{ width: 90 }}>Unit</th>
                  <th className="num" style={{ width: 130 }}>Price / unit</th>
                  <th className="num" style={{ width: 120 }}>Line total</th>
                  <th style={{ width: 40 }}></th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l, i) => {
                  const isNew = l.stock_item_id === '__new__';
                  const si = stockMap[l.stock_item_id];
                  const differs = si && l.unit_code !== si.unit_code;
                  const lt = lineTotal(l);
                  return (
                    <tr key={i}>
                      <td>
                        {isNew ? (
                          <div className="pf-newitem">
                            <input
                              autoFocus
                              placeholder="New item name — e.g. Burger Box"
                              value={l.newName}
                              onChange={(e) => setLine(i, { newName: e.target.value })}
                            />
                            <select value={l.kind} onChange={(e) => setLine(i, { kind: e.target.value })}>
                              {KIND_OPTIONS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                            </select>
                            <button type="button" className="link-btn" onClick={() => setLine(i, { stock_item_id: '', newName: '' })}>
                              ← existing
                            </button>
                          </div>
                        ) : (
                          <div className="pf-pick">
                            <select value={l.stock_item_id} onChange={(e) => pickItem(i, e.target.value)}>
                              <option value="">Select item…</option>
                              {itemGroups.map((g) => (
                                <optgroup key={g.kind} label={g.label}>
                                  {g.rows.map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {g.kind === '__low__'
                                        ? `${s.name} — ${num(s.current_qty)} ${s.unit_code} left`
                                        : s.name}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                            <button type="button" className="btn sm" onClick={() => pickItem(i, '__new__')}>+ New</button>
                          </div>
                        )}
                        {(differs || (isNew && l.kind === 'packaging')) && (
                          <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
                            {isNew && l.kind === 'packaging'
                              ? "New packaging — you'll choose which dishes use it next"
                              : `Stored in ${si.unit_code} — converted automatically`}
                          </div>
                        )}
                      </td>
                      <td className="num">
                        <input type="number" min="0" step="0.001" placeholder="0" value={l.qty}
                          onChange={(e) => setLine(i, { qty: e.target.value })} />
                      </td>
                      <td>
                        <select value={l.unit_code} onChange={(e) => setLine(i, { unit_code: e.target.value })}>
                          {unitsForLine(l).map((u) => <option key={u} value={u}>{u}</option>)}
                        </select>
                      </td>
                      <td className="num">
                        <input type="number" min="0" step="0.01" placeholder="0.00" value={l.unit_price}
                          onChange={(e) => setLine(i, { unit_price: e.target.value })} />
                      </td>
                      <td className="num">{lt > 0 ? money(lt, currency) : '—'}</td>
                      <td className="right">
                        <button className="pline-x" onClick={() => removeLine(i)} disabled={lines.length === 1}
                          title="Remove item" aria-label="Remove item">✕</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <button className="add-line" onClick={addLine}>+ Add another item</button>

          <div className="buy-total">
            <span>Total</span>
            <span className="bt-amt">{money(total, currency)}</span>
          </div>

          <div className="btn-row mt" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" disabled={busy || !valid} onClick={() => save(false)}>Save for later</button>
            <button className="btn primary" disabled={busy || !valid} onClick={() => save(true)}>
              {busy ? 'Saving…' : `Add to stock · ${money(total, currency)}`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// Read-only view of one purchase, with its lines split into Food and Non-food.
function PurchaseDetailModal({ id, currency, onClose }) {
  const purchase = useFetch(`/purchases/${id}`, [id]);
  const p = purchase.data;
  const lines = p?.lines || [];
  const groups = [
    { key: 'food', label: 'Food items', kinds: ['ingredient', 'drink'] },
    { key: 'nonfood', label: 'Non-food items', kinds: ['packaging', 'other'] },
  ]
    .map((g) => ({ ...g, rows: lines.filter((l) => g.kinds.includes(l.stock_item_kind)) }))
    .filter((g) => g.rows.length);

  return (
    <Modal title={p ? `Purchase · ${date(p.purchase_date)}` : 'Purchase'} onClose={onClose}>
      {purchase.loading || !p ? (
        <Spinner />
      ) : (
        <>
          <div className="flex between items-center" style={{ marginBottom: 12 }}>
            <span className="muted">{p.invoice_no ? `Invoice ${p.invoice_no}` : 'No invoice'}</span>
            {p.is_posted ? <Badge status="completed" /> : <span className="badge open">draft</span>}
          </div>
          {groups.map((g) => (
            <div key={g.key} style={{ marginBottom: 14 }}>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>{g.label}</div>
              <table>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="num">Qty</th>
                    <th className="num">Price</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {g.rows.map((l) => (
                    <tr key={l.id}>
                      <td>{l.stock_item_name}</td>
                      <td className="num">{num(l.qty)} {l.unit_code}</td>
                      <td className="num">{money(l.unit_price, currency)}</td>
                      <td className="num">{money(l.line_total, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          <div className="buy-total">
            <span>Total</span>
            <span className="bt-amt">{money(p.total, currency)}</span>
          </div>
        </>
      )}
    </Modal>
  );
}
