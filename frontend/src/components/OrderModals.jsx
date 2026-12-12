import { useEffect, useMemo, useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Badge, Modal } from './ui';
import { money } from '../lib/format';

export function tableLabel(tables, id) {
  return tables?.find((t) => t.id === id)?.label || 'Table';
}

// Work out whether a dish can be added to an order of this type, and a short
// label to show. Out of ingredients => not addable (until purchased). Takeaway
// packaging short or low ingredients => a heads-up, still addable.
function availStatus(a, orderType) {
  if (!a || !a.has_recipe) return { addable: true, label: null, cls: '' };
  if (!a.ing_ok) return { addable: false, label: `Out: ${a.ing_out.join(', ')}`, cls: 'out' };
  if (orderType !== 'dine_in' && a.pack_out && a.pack_out.length) {
    return { addable: true, label: `Kit out: ${a.pack_out.join(', ')}`, cls: 'warn' };
  }
  if (a.low) return { addable: true, label: 'Low', cls: 'warn' };
  return { addable: true, label: null, cls: '' };
}

export function priceForType(mi, type) {
  // Takeaway/delivery sell price = dine-in price + the takeaway add-on (packaging).
  const base = Number(mi.price) || 0;
  if (type === 'dine_in') return base;
  return base + (Number(mi.takeaway_price) || 0);
}

/* ------------------------------------------------------------------ */
/* Create: pick type + (required, not-held) table, pick the waitress    */
/* serving this order, build the cart. A table can be added on the fly. */
/* ------------------------------------------------------------------ */
export function NewOrderModal({ onClose, onCreated, currency, heldIds, initialTableId }) {
  const menu = useFetch('/menu-items?is_available=true&limit=500', []);
  const menuCats = useFetch('/menu-categories', []);
  const staff = useFetch('/staff?is_active=true&limit=200', []);
  const tablesFetch = useFetch('/dining-tables', []);
  const tables = tablesFetch.data || [];
  const availFetch = useFetch('/reports/order-availability', []);
  const availMap = useMemo(
    () => Object.fromEntries(((availFetch.data?.items) || []).map((a) => [a.menu_item_id, a])),
    [availFetch.data]
  );
  const orderPack = availFetch.data?.order_pack;
  const [orderType, setOrderType] = useState('dine_in');
  const [tableId, setTableId] = useState(initialTableId || '');
  const [waiterId, setWaiterId] = useState('');
  const [customer, setCustomer] = useState('');
  const [cart, setCart] = useState([]); // { menu_item_id, name, price, qty }
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [addingTable, setAddingTable] = useState(false);
  const [newTableLabel, setNewTableLabel] = useState('');
  const [search, setSearch] = useState('');
  const [cat, setCat] = useState('all'); // selected category filter

  // Menu grouped by category, filtered by search + selected category — so a long
  // menu (hundreds of items) stays easy to scan and select from.
  const menuGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const items = (menu.data || []).filter(
      (mi) => (!q || mi.name.toLowerCase().includes(q)) && (cat === 'all' || (mi.category_id || 'none') === cat)
    );
    const byCat = new Map();
    for (const mi of items) {
      const key = mi.category_id || 'none';
      if (!byCat.has(key)) byCat.set(key, []);
      byCat.get(key).push(mi);
    }
    const out = [];
    for (const c of menuCats.data || []) if (byCat.has(c.id)) out.push({ id: c.id, name: c.name, rows: byCat.get(c.id) });
    if (byCat.has('none')) out.push({ id: 'none', name: 'Uncategorized', rows: byCat.get('none') });
    return out;
  }, [menu.data, menuCats.data, search, cat]);

  const resultCount = menuGroups.reduce((n, g) => n + g.rows.length, 0);

  // Add a table on the spot so a brand-new restaurant isn't stuck.
  async function addTable() {
    const label = newTableLabel.trim();
    if (!label) return;
    setError(null);
    try {
      const t = await http.post('/dining-tables', { label });
      setNewTableLabel('');
      setAddingTable(false);
      await tablesFetch.reload();
      setTableId(t.id);
    } catch (e) {
      setError(e.friendlyMessage);
    }
  }

  function priceFor(mi) {
    return priceForType(mi, orderType);
  }
  function add(mi) {
    setCart((c) => {
      const found = c.find((x) => x.menu_item_id === mi.id);
      if (found) return c.map((x) => (x.menu_item_id === mi.id ? { ...x, qty: x.qty + 1 } : x));
      return [...c, { menu_item_id: mi.id, name: mi.name, price: Number(priceFor(mi)), qty: 1 }];
    });
  }
  function setQty(id, qty) {
    setCart((c) => c.map((x) => (x.menu_item_id === id ? { ...x, qty } : x)).filter((x) => x.qty > 0));
  }

  const subtotal = cart.reduce((s, x) => s + x.price * x.qty, 0);
  const needsTable = orderType === 'dine_in';
  const canCreate = cart.length > 0 && (!needsTable || tableId);

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      const order = await http.post('/orders', {
        order_type: orderType,
        table_id: needsTable ? tableId : null,
        waiter_id: needsTable ? waiterId || null : null,
        customer_name: customer || null,
        items: cart.map((x) => ({ menu_item_id: x.menu_item_id, qty: x.qty })),
      });
      onCreated(order.id);
    } catch (e) {
      setError(e.friendlyMessage);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="New order"
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !canCreate} onClick={submit}>
            {busy ? 'Creating…' : `Create · ${money(subtotal, currency)}`}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <div className="inline" style={{ marginBottom: 12 }}>
        <div style={{ flex: 1 }}>
          <label>Order type</label>
          <select
            value={orderType}
            onChange={(e) => {
              setOrderType(e.target.value);
              setCart((c) => c.map((x) => {
                const mi = menu.data?.find((m) => m.id === x.menu_item_id);
                return mi ? { ...x, price: Number(priceForType(mi, e.target.value)) } : x;
              }));
            }}
          >
            <option value="dine_in">Dine-in</option>
            <option value="takeaway">Takeaway</option>
          </select>
        </div>
        {needsTable ? (
          <div style={{ flex: 1 }}>
            <label>Table *</label>
            {addingTable ? (
              <div className="flex items-center gap">
                <input
                  autoFocus
                  placeholder="e.g. T1"
                  value={newTableLabel}
                  onChange={(e) => setNewTableLabel(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addTable()}
                />
                <button type="button" className="btn sm primary" onClick={addTable} disabled={!newTableLabel.trim()}>Add</button>
                <button type="button" className="btn sm" onClick={() => { setAddingTable(false); setNewTableLabel(''); }}>✕</button>
              </div>
            ) : (
              <div className="flex items-center gap">
                <select value={tableId} onChange={(e) => setTableId(e.target.value)} required style={{ flex: 1 }}>
                  <option value="">Select a table…</option>
                  {tables.map((t) => (
                    <option key={t.id} value={t.id} disabled={heldIds.has(t.id)}>
                      {t.label}{heldIds.has(t.id) ? ' — occupied' : ''}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn sm" onClick={() => setAddingTable(true)}>+ New</button>
              </div>
            )}
          </div>
        ) : (
          <div style={{ flex: 1 }}>
            <label>Customer</label>
            <input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Name" />
          </div>
        )}
      </div>

      {needsTable && (
        <div className="inline" style={{ marginBottom: 12 }}>
          <div style={{ flex: 1 }}>
            <label>Served by (waitress)</label>
            <select value={waiterId} onChange={(e) => setWaiterId(e.target.value)}>
              <option value="">— choose a waitress —</option>
              {(staff.data || []).map((s) => (
                <option key={s.id} value={s.id}>{s.full_name}</option>
              ))}
            </select>
          </div>
        </div>
      )}

      {needsTable && !tableId && !addingTable && (
        <div className="muted" style={{ marginBottom: 8 }}>
          {tables.length === 0
            ? 'No tables yet — press “+ New” to add the table being taken.'
            : 'Pick the table being taken (occupied tables are disabled), or add a new one.'}
        </div>
      )}

      {orderType !== 'dine_in' && orderPack && !orderPack.ok && (
        <Alert kind="warn">
          ⚠ Takeaway packaging is out: <strong>{orderPack.out.join(', ')}</strong>. Purchase it so takeaway orders can be packed.
        </Alert>
      )}

      <label>Menu</label>
      <div className="menu-browser">
        <div className="menu-browser-head">
          <input
            className="menu-search"
            placeholder="🔍 Search menu…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="range-tabs cat-chips">
            <button type="button" className={`range-tab${cat === 'all' ? ' active' : ''}`} onClick={() => setCat('all')}>
              All
            </button>
            {(menuCats.data || []).map((c) => (
              <button
                key={c.id}
                type="button"
                className={`range-tab${cat === c.id ? ' active' : ''}`}
                onClick={() => setCat(c.id)}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>

        <div className="menu-browser-list">
          {menu.loading ? (
            <Spinner />
          ) : resultCount === 0 ? (
            <div className="muted" style={{ padding: 16, textAlign: 'center' }}>No matching items.</div>
          ) : (
            menuGroups.map((g) => (
              <div key={g.id} className="menu-group">
                <div className="menu-group-head">{g.name} <span className="muted">· {g.rows.length}</span></div>
                {g.rows.map((mi) => {
                  const st = availStatus(availMap[mi.id], orderType);
                  const inCart = cart.find((x) => x.menu_item_id === mi.id);
                  return (
                    <div key={mi.id} className="menu-row" style={{ opacity: st.addable ? 1 : 0.6 }}>
                      <span className="flex items-center gap" style={{ flexWrap: 'wrap' }}>
                        {mi.name}
                        {inCart && <span className="avail-tag incart">× {inCart.qty}</span>}
                        {st.label && <span className={`avail-tag ${st.cls}`}>{st.cls === 'out' ? '⛔' : '⚠'} {st.label}</span>}
                      </span>
                      <span className="flex items-center gap">
                        <span className="muted">{money(priceFor(mi), currency)}</span>
                        <button className="btn sm" disabled={!st.addable} title={st.addable ? '' : 'Out of stock — purchase ingredients first'} onClick={() => add(mi)}>+</button>
                      </span>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>

      {cart.length > 0 && (
        <table>
          <tbody>
            {cart.map((x) => (
              <tr key={x.menu_item_id}>
                <td>{x.name}</td>
                <td style={{ width: 90 }}>
                  <input type="number" min="0" value={x.qty} onChange={(e) => setQty(x.menu_item_id, Number(e.target.value))} />
                </td>
                <td className="num">{money(x.price * x.qty, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Detail: change quantities, set "pack leftovers", reassign the        */
/* waitress, take payment (pre-filled to the balance), then complete.   */
/* ------------------------------------------------------------------ */
export function OrderDetailModal({ id, onClose, onChanged, currency }) {
  const order = useFetch(`/orders/${id}`, [id]);
  const methods = useFetch('/payment-methods?is_active=true', []);
  const menu = useFetch('/menu-items?is_available=true&limit=200', []);
  const staff = useFetch('/staff?is_active=true&limit=200', []);
  const availFetch = useFetch('/reports/order-availability', []);
  const availMap = useMemo(
    () => Object.fromEntries(((availFetch.data?.items) || []).map((a) => [a.menu_item_id, a])),
    [availFetch.data]
  );
  const orderPack = availFetch.data?.order_pack;
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState('');
  const [amount, setAmount] = useState('');
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const [showBreak, setShowBreak] = useState(false);

  const o = order.data;
  const isOpen = o?.status === 'open';
  const paid = (o?.payments || []).reduce((s, p) => s + Number(p.amount), 0);
  const total = o ? Number(o.total) : 0;
  const remaining = Math.max(0, total - paid);
  const fullyPaid = o ? paid + 0.001 >= total && total > 0 : false;
  const waiterName = o?.waiter_id
    ? (staff.data || []).find((s) => s.id === o.waiter_id)?.full_name
    : null;
  const hasBreakdown = o
    ? Number(o.service_charge) > 0 ||
      Number(o.vat) > 0 ||
      Number(o.discount) > 0 ||
      Number(o.extra_fee) > 0
    : false;

  useEffect(() => {
    if (o) setAmount(remaining > 0 ? String(remaining) : '');
  }, [o?.total, paid]); // eslint-disable-line react-hooks/exhaustive-deps

  async function act(fn) {
    setError(null);
    setBusy(true);
    try {
      await fn();
      await order.reload();
      onChanged();
    } catch (e) {
      setError(e.friendlyMessage);
    } finally {
      setBusy(false);
    }
  }

  const changeQty = (item, qty) =>
    act(() =>
      qty <= 0
        ? http.del(`/orders/${id}/items/${item.id}`)
        : http.patch(`/orders/${id}/items/${item.id}`, { qty })
    );

  const addMenuItem = (mi) =>
    act(() => http.post(`/orders/${id}/items`, { menu_item_id: mi.id, qty: 1 }));

  const filteredMenu = (menu.data || []).filter((mi) =>
    mi.name.toLowerCase().includes(search.trim().toLowerCase())
  );

  return (
    <Modal title={o ? `Order #${o.ticket_no}` : 'Order'} onClose={onClose}>
      {order.loading || !o ? (
        <Spinner />
      ) : (
        <>
          <Alert>{error}</Alert>
          <div className="flex between items-center" style={{ marginBottom: 12 }}>
            <span className="badge gray">{o.order_type.replace('_', ' ')}</span>
            <Badge status={o.status} />
          </div>

          {/* Who is serving this order (dine-in) */}
          {o.order_type === 'dine_in' && (
            isOpen ? (
              <div className="field" style={{ marginBottom: 12 }}>
                <label>Served by</label>
                <select
                  value={o.waiter_id || ''}
                  disabled={busy}
                  onChange={(e) =>
                    act(() => http.patch(`/orders/${id}`, { waiter_id: e.target.value || null }))
                  }
                >
                  <option value="">— no waitress —</option>
                  {(staff.data || []).map((s) => (
                    <option key={s.id} value={s.id}>{s.full_name}</option>
                  ))}
                </select>
              </div>
            ) : (
              waiterName && (
                <div className="muted" style={{ marginBottom: 12 }}>Served by {waiterName}</div>
              )
            )
          )}

          {/* Dine-in: pack leftovers to go */}
          {isOpen && o.order_type === 'dine_in' && (
            <label className="flex items-center gap" style={{ fontWeight: 600, marginBottom: 4, cursor: 'pointer' }}>
              <input
                type="checkbox"
                style={{ width: 'auto' }}
                disabled={busy}
                checked={o.pack_leftovers}
                onChange={() => act(() => http.patch(`/orders/${id}`, { pack_leftovers: !o.pack_leftovers }))}
              />
              Pack leftovers to go
            </label>
          )}
          {isOpen && o.order_type === 'dine_in' && (
            <div className="muted" style={{ fontSize: 12, marginBottom: 12, marginLeft: 26 }}>
              Adds a takeaway box/bag and a small fee when you finish the order.
            </div>
          )}
          {o.order_type === 'dine_in' && o.pack_leftovers && !isOpen && (
            <div className="muted" style={{ marginBottom: 12 }}>Packed leftovers to go.</div>
          )}

          {/* Items — change quantity while open */}
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th className="num" style={{ width: 120 }}>Qty</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {o.items.map((it) => (
                <tr key={it.id}>
                  <td>{it.name}</td>
                  <td className="num">
                    {isOpen ? (
                      <span className="flex items-center gap" style={{ justifyContent: 'flex-end' }}>
                        <button className="btn sm" disabled={busy} onClick={() => changeQty(it, Number(it.qty) - 1)}>−</button>
                        <span style={{ minWidth: 20, textAlign: 'center' }}>{Number(it.qty)}</span>
                        <button className="btn sm" disabled={busy} onClick={() => changeQty(it, Number(it.qty) + 1)}>+</button>
                      </span>
                    ) : (
                      Number(it.qty)
                    )}
                  </td>
                  <td className="num">{money(it.line_total, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Add more items to an open order (e.g. a second round) */}
          {isOpen && (
            <div className="mt">
              {adding ? (
                <div className="card" style={{ background: 'var(--bg-subtle, #fafafa)', padding: 12 }}>
                  <div className="flex between items-center" style={{ marginBottom: 8 }}>
                    <strong>Add items</strong>
                    <button className="btn sm" onClick={() => { setAdding(false); setSearch(''); }}>Done</button>
                  </div>
                  <input
                    placeholder="Search menu…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    style={{ marginBottom: 8 }}
                  />
                  {o.order_type !== 'dine_in' && orderPack && !orderPack.ok && (
                    <Alert kind="warn">
                      ⚠ Takeaway packaging is out: <strong>{orderPack.out.join(', ')}</strong>. Purchase it to pack takeaway orders.
                    </Alert>
                  )}
                  <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                    {menu.loading ? (
                      <Spinner />
                    ) : filteredMenu.length ? (
                      filteredMenu.map((mi) => {
                        const st = availStatus(availMap[mi.id], o.order_type);
                        return (
                          <div
                            key={mi.id}
                            className="flex between items-center"
                            style={{ padding: '8px 10px', borderTop: '1px solid var(--border)', opacity: st.addable ? 1 : 0.6 }}
                          >
                            <span className="flex items-center gap">
                              {mi.name}
                              {st.label && <span className={`avail-tag ${st.cls}`}>{st.cls === 'out' ? '⛔' : '⚠'} {st.label}</span>}
                            </span>
                            <span className="flex items-center gap">
                              <span className="muted">{money(priceForType(mi, o.order_type), currency)}</span>
                              <button className="btn sm primary" disabled={busy || !st.addable} title={st.addable ? '' : 'Out of stock — purchase ingredients first'} onClick={() => addMenuItem(mi)}>+</button>
                            </span>
                          </div>
                        );
                      })
                    ) : (
                      <div className="muted" style={{ padding: 12 }}>No matching items.</div>
                    )}
                  </div>
                </div>
              ) : (
                <button className="btn" onClick={() => setAdding(true)}>+ Add items</button>
              )}
            </div>
          )}

          {/* Summary — one clear Total, with optional details */}
          <div className="order-summary">
            <div className="os-total">
              <span>Total</span>
              <span>{money(o.total, currency)}</span>
            </div>
            {hasBreakdown && (
              <>
                <button type="button" className="link-btn" onClick={() => setShowBreak((v) => !v)}>
                  {showBreak ? 'Hide details' : 'See how this adds up'}
                </button>
                {showBreak && (
                  <div className="os-breakdown">
                    <div className="os-row"><span>Items</span><span>{money(o.subtotal, currency)}</span></div>
                    {Number(o.extra_fee) > 0 && <div className="os-row"><span>Extra fee</span><span>{money(o.extra_fee, currency)}</span></div>}
                    {Number(o.service_charge) > 0 && <div className="os-row"><span>Service charge</span><span>{money(o.service_charge, currency)}</span></div>}
                    {Number(o.discount) > 0 && <div className="os-row"><span>Discount</span><span>- {money(o.discount, currency)}</span></div>}
                    {Number(o.vat) > 0 && <div className="os-row"><span>VAT (tax)</span><span>{money(o.vat, currency)}</span></div>}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Payment — the cashier's main action while the order is open */}
          {isOpen && o.items.length > 0 && (
            <div className="pay-box">
              {remaining > 0 ? (
                <div className="pay-due">
                  <span>Left to pay</span>
                  <strong>{money(remaining, currency)}</strong>
                </div>
              ) : (
                <div className="pay-paid">✓ Paid in full</div>
              )}

              {remaining > 0 && (
                <>
                  <div className="muted" style={{ margin: '14px 0 8px' }}>How did the customer pay?</div>
                  <div className="method-chips">
                    {methods.data?.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`method-chip${method === m.id ? ' active' : ''}`}
                        onClick={() => setMethod(m.id)}
                      >
                        {m.name}
                      </button>
                    ))}
                  </div>
                  <div className="inline" style={{ marginTop: 12 }}>
                    <div style={{ flex: 1 }}>
                      <label>Amount received</label>
                      <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} />
                    </div>
                    <button
                      className="btn primary"
                      disabled={busy || !method || !amount}
                      onClick={() =>
                        act(async () => {
                          await http.post(`/orders/${id}/payments`, {
                            payment_method_id: method,
                            amount: Number(amount),
                          });
                          setMethod('');
                        })
                      }
                    >
                      Save payment
                    </button>
                  </div>
                </>
              )}

              {o.payments.length > 0 && (
                <div className="paid-list">
                  {o.payments.map((p) => (
                    <div key={p.id} className="os-row">
                      <span>{p.method}</span>
                      <span>{money(p.amount, currency)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* How a finished/cancelled order was paid */}
          {!isOpen && o.payments.length > 0 && (
            <div className="paid-list mt">
              <div className="muted" style={{ marginBottom: 4 }}>Paid with</div>
              {o.payments.map((p) => (
                <div key={p.id} className="os-row">
                  <span>{p.method}</span>
                  <span>{money(p.amount, currency)}</span>
                </div>
              ))}
            </div>
          )}

          {isOpen && (
            <>
              {!fullyPaid && o.items.length > 0 && (
                <div className="muted mt" style={{ textAlign: 'center' }}>
                  Take the full payment above, then press <strong>Finish order</strong>.
                </div>
              )}
              <div className="btn-row mt">
                <button
                  className="btn success"
                  style={{ flex: 1 }}
                  disabled={busy || o.items.length === 0 || !fullyPaid}
                  onClick={() => act(() => http.post(`/orders/${id}/complete`))}
                >
                  ✓ Finish order
                </button>
                <button
                  className="btn danger"
                  disabled={busy}
                  onClick={() => {
                    const reason = prompt('Why are you cancelling this order?');
                    if (reason) act(() => http.post(`/orders/${id}/cancel`, { reason }));
                  }}
                >
                  Cancel
                </button>
              </div>
            </>
          )}

          {o.status === 'completed' && (
            <div className="muted mt">
              Food cost {money(o.food_cost, currency)} · Packaging {money(o.packaging_cost, currency)}
            </div>
          )}
          {o.status === 'cancelled' && o.cancel_reason && (
            <div className="muted mt">Cancelled: {o.cancel_reason}</div>
          )}
        </>
      )}
    </Modal>
  );
}
