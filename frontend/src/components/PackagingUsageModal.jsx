import { useEffect, useMemo, useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Empty, Modal, Field } from './ui';

/**
 * Decide which dishes use a takeaway packaging item (a box, bag, cup…).
 * Two logical choices, kept simple for first-time users:
 *   • Every takeaway order  → one per order (packaging_rules_order), e.g. a carry bag.
 *   • Only chosen dishes    → per dish (packaging_rules_item), e.g. a juice cup for juices.
 * Choosing dishes is where "all juices" is done: filter by category, tick them.
 *
 * `item` is the packaging stock item ({ id, name }). Shared by the Stock page
 * and the purchase flow (right after a new packaging item is created).
 */
export default function PackagingUsageModal({ item, onClose, onSaved, intro }) {
  const menu = useFetch('/menu-items?limit=300', []);
  const cats = useFetch('/menu-categories', []);
  const itemRules = useFetch('/packaging-rules/item?order_type=takeaway&limit=500', []);
  const orderRules = useFetch('/packaging-rules/order?order_type=takeaway&limit=500', []);

  const loading = menu.loading || cats.loading || itemRules.loading || orderRules.loading;

  // Existing rules that use THIS packaging item.
  const myItemRules = useMemo(
    () => (itemRules.data || []).filter((r) => r.stock_item_id === item.id),
    [itemRules.data, item.id]
  );
  const myOrderRule = useMemo(
    () => (orderRules.data || []).find((r) => r.stock_item_id === item.id) || null,
    [orderRules.data, item.id]
  );

  const [mode, setMode] = useState('some'); // 'all' | 'some'
  const [qty, setQty] = useState('1');
  const [selected, setSelected] = useState(() => new Set());
  const [catFilter, setCatFilter] = useState('');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  // Fill the form from existing rules once everything has loaded.
  useEffect(() => {
    if (loading || ready) return;
    if (myOrderRule) {
      setMode('all');
      setQty(String(Number(myOrderRule.qty)));
    } else if (myItemRules.length) {
      setMode('some');
      setSelected(new Set(myItemRules.map((r) => r.menu_item_id)));
      setQty(String(Number(myItemRules[0].qty)));
    }
    setReady(true);
  }, [loading, ready, myOrderRule, myItemRules]);

  const catName = (id) => cats.data?.find((c) => c.id === id)?.name || 'Uncategorised';
  const shown = useMemo(
    () => (menu.data || []).filter((m) => !catFilter || m.category_id === catFilter),
    [menu.data, catFilter]
  );
  const allShownSelected = shown.length > 0 && shown.every((m) => selected.has(m.id));

  function toggle(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function toggleAllShown() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allShownSelected) shown.forEach((m) => next.delete(m.id));
      else shown.forEach((m) => next.add(m.id));
      return next;
    });
  }

  async function save() {
    setError(null);
    setBusy(true);
    const q = Number(qty) || 1;
    try {
      if (mode === 'all') {
        // Every takeaway order: drop any per-dish rules so it isn't double-counted.
        for (const r of myItemRules) await http.del(`/packaging-rules/item/${r.id}`);
        if (myOrderRule) {
          if (Number(myOrderRule.qty) !== q)
            await http.patch(`/packaging-rules/order/${myOrderRule.id}`, { qty: q });
        } else {
          await http.post('/packaging-rules/order', {
            order_type: 'takeaway',
            stock_item_id: item.id,
            qty: q,
          });
        }
      } else {
        // Only chosen dishes: remove the order-wide rule if it was set before.
        if (myOrderRule) await http.del(`/packaging-rules/order/${myOrderRule.id}`);
        const byItem = new Map(myItemRules.map((r) => [r.menu_item_id, r]));
        for (const mid of selected) {
          const ex = byItem.get(mid);
          if (!ex)
            await http.post('/packaging-rules/item', {
              menu_item_id: mid,
              order_type: 'takeaway',
              stock_item_id: item.id,
              qty: q,
            });
          else if (Number(ex.qty) !== q)
            await http.patch(`/packaging-rules/item/${ex.id}`, { qty: q });
        }
        for (const r of myItemRules)
          if (!selected.has(r.menu_item_id)) await http.del(`/packaging-rules/item/${r.id}`);
      }
      onSaved();
    } catch (e) {
      setError(e.friendlyMessage);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Used by · ${item.name}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>{intro ? 'Skip for now' : 'Cancel'}</button>
          <button className="btn primary" disabled={busy || loading} onClick={save}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>
        {intro || 'When is this packaging taken from the store for takeaway orders?'}
      </p>

      {loading ? (
        <Spinner />
      ) : (
        <>
          <div className="choice-row">
            <button
              type="button"
              className={`choice ${mode === 'all' ? 'active' : ''}`}
              onClick={() => setMode('all')}
            >
              <div className="ch-title">Every takeaway order</div>
              <div className="ch-sub">One per order — e.g. a carry bag</div>
            </button>
            <button
              type="button"
              className={`choice ${mode === 'some' ? 'active' : ''}`}
              onClick={() => setMode('some')}
            >
              <div className="ch-title">Only chosen dishes</div>
              <div className="ch-sub">e.g. a cup for every juice</div>
            </button>
          </div>

          <Field label={mode === 'all' ? 'How many per order' : 'How many per dish'}>
            <input
              type="number" min="1" step="1" style={{ maxWidth: 120 }}
              value={qty} onChange={(e) => setQty(e.target.value)}
            />
          </Field>

          {mode === 'some' && (
            <>
              <div className="flex between items-center" style={{ margin: '4px 0 8px' }}>
                <select
                  value={catFilter}
                  onChange={(e) => setCatFilter(e.target.value)}
                  style={{ maxWidth: 220 }}
                >
                  <option value="">All categories</option>
                  {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <button type="button" className="btn sm" onClick={toggleAllShown} disabled={!shown.length}>
                  {allShownSelected ? 'Clear shown' : 'Select all shown'}
                </button>
              </div>

              {shown.length ? (
                <div className="check-list">
                  {shown.map((m) => (
                    <label key={m.id} className="check-row">
                      <input type="checkbox" checked={selected.has(m.id)} onChange={() => toggle(m.id)} />
                      <span>{m.name}</span>
                      <span className="cr-cat">{catName(m.category_id)}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <Empty>No menu items{catFilter ? ' in this category' : ''} yet.</Empty>
              )}

              <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                {selected.size} dish{selected.size === 1 ? '' : 'es'} selected.
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
