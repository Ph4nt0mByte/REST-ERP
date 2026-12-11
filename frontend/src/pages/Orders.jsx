import { useEffect, useMemo, useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Empty, Badge, Modal } from '../components/ui';
import { money, dateTime, today } from '../lib/format';
import { useAuth } from '../context/AuthContext';

export default function Orders() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const [status, setStatus] = useState('');
  const [day, setDay] = useState(today());
  const [creating, setCreating] = useState(false);
  const [newTableId, setNewTableId] = useState(null); // preselected table for a new order
  const [openId, setOpenId] = useState(null);

  const q = `/orders?business_date=${day}${status ? `&status=${status}` : ''}&limit=100`;
  const orders = useFetch(q, [day, status]);
  const tables = useFetch('/dining-tables', []);
  // Open orders across all days → used to know which tables are currently held.
  const openOrders = useFetch('/orders?status=open&limit=500', []);

  function refreshAll() {
    orders.reload();
    openOrders.reload();
  }

  // table_id -> the open order holding it
  const heldByTable = useMemo(() => {
    const m = new Map();
    for (const o of openOrders.data || []) if (o.table_id) m.set(o.table_id, o);
    return m;
  }, [openOrders.data]);

  function startNewOrder(tableId = null) {
    setNewTableId(tableId);
    setCreating(true);
  }

  return (
    <>
      {/* Tables: green = free, red = held (click to open its order) */}
      {tables.data?.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="flex between items-center" style={{ marginBottom: 12 }}>
            <h3 style={{ margin: 0 }}>Tables</h3>
            <span className="muted" style={{ fontSize: 12 }}>
              green = open · red = hold (click a held table to open its order)
            </span>
          </div>
          <div className="table-strip">
            {tables.data.map((t) => {
              const held = heldByTable.get(t.id);
              return (
                <button
                  key={t.id}
                  className={`table-chip ${held ? 'hold' : 'open'}`}
                  onClick={() => (held ? setOpenId(held.id) : startNewOrder(t.id))}
                >
                  {t.label}
                  <small>{held ? `hold · #${held.ticket_no}` : 'open'}</small>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="card">
        <div className="flex between items-center" style={{ marginBottom: 16 }}>
          <div className="inline">
            <div>
              <label>Date</label>
              <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            </div>
            <div>
              <label>Status</label>
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">All</option>
                <option value="open">Open</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
          </div>
          <button className="btn primary" onClick={() => startNewOrder(null)}>
            + New order
          </button>
        </div>

        {orders.loading ? (
          <Spinner />
        ) : orders.error ? (
          <Alert>{orders.error}</Alert>
        ) : orders.data?.length ? (
          <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Type</th>
                <th>Customer / Table</th>
                <th>Status</th>
                <th className="num">Total</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {orders.data.map((o) => (
                <tr key={o.id} style={{ cursor: 'pointer' }} onClick={() => setOpenId(o.id)}>
                  <td>#{o.ticket_no}</td>
                  <td>{o.order_type.replace('_', ' ')}</td>
                  <td>{o.customer_name || (o.table_id ? tableLabel(tables.data, o.table_id) : '—')}</td>
                  <td><Badge status={o.status} /></td>
                  <td className="num">{money(o.total, currency)}</td>
                  <td className="muted">{dateTime(o.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        ) : (
          <Empty>No orders for this day.</Empty>
        )}
      </div>

      {creating && (
        <NewOrderModal
          currency={currency}
          tables={tables.data || []}
          heldIds={new Set(heldByTable.keys())}
          initialTableId={newTableId}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            refreshAll();
            setOpenId(id); // open it so you can take payment and complete
          }}
        />
      )}

      {openId && (
        <OrderDetailModal
          id={openId}
          currency={currency}
          onClose={() => setOpenId(null)}
          onChanged={refreshAll}
        />
      )}
    </>
  );
}

function tableLabel(tables, id) {
  return tables?.find((t) => t.id === id)?.label || 'Table';
}

function priceForType(mi, type) {
  return type !== 'dine_in' && mi.takeaway_price != null ? mi.takeaway_price : mi.price;
}

/* ------------------------------------------------------------------ */
/* Create: pick type + (required, not-held) table, build the cart.     */
/* ------------------------------------------------------------------ */
function NewOrderModal({ onClose, onCreated, currency, tables, heldIds, initialTableId }) {
  const menu = useFetch('/menu-items?is_available=true&limit=200', []);
  const [orderType, setOrderType] = useState('dine_in');
  const [tableId, setTableId] = useState(initialTableId || '');
  const [customer, setCustomer] = useState('');
  const [cart, setCart] = useState([]); // { menu_item_id, name, price, qty }
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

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
            <select value={tableId} onChange={(e) => setTableId(e.target.value)} required>
              <option value="">Select a table…</option>
              {tables.map((t) => (
                <option key={t.id} value={t.id} disabled={heldIds.has(t.id)}>
                  {t.label}{heldIds.has(t.id) ? ' — occupied' : ''}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div style={{ flex: 1 }}>
            <label>Customer</label>
            <input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Name" />
          </div>
        )}
      </div>

      {needsTable && !tableId && (
        <div className="muted" style={{ marginBottom: 8 }}>
          A free table is required for dine-in orders (occupied tables are disabled).
        </div>
      )}
      {needsTable && tables.length === 0 && (
        <Alert kind="error">No tables exist yet. Add one under Tables first.</Alert>
      )}

      <label>Menu</label>
      <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8, padding: 6, marginBottom: 12 }}>
        {menu.loading ? (
          <Spinner />
        ) : (
          menu.data?.map((mi) => (
            <div key={mi.id} className="flex between items-center" style={{ padding: '6px 8px' }}>
              <span>{mi.name}</span>
              <span className="flex items-center gap">
                <span className="muted">{money(priceFor(mi), currency)}</span>
                <button className="btn sm" onClick={() => add(mi)}>+</button>
              </span>
            </div>
          ))
        )}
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
/* Detail: change quantities, set "pack leftovers", take payment       */
/* (pre-filled to the balance), then complete (payment required).      */
/* ------------------------------------------------------------------ */
function OrderDetailModal({ id, onClose, onChanged, currency }) {
  const order = useFetch(`/orders/${id}`, [id]);
  const methods = useFetch('/payment-methods?is_active=true', []);
  const menu = useFetch('/menu-items?is_available=true&limit=200', []);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState('');
  const [amount, setAmount] = useState('');
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');

  const o = order.data;
  const isOpen = o?.status === 'open';
  const paid = (o?.payments || []).reduce((s, p) => s + Number(p.amount), 0);
  const total = o ? Number(o.total) : 0;
  const remaining = Math.max(0, total - paid);
  const fullyPaid = o ? paid + 0.001 >= total && total > 0 : false;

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

          {/* Dine-in: pack leftovers to go */}
          {isOpen && o.order_type === 'dine_in' && (
            <label className="flex items-center gap" style={{ fontWeight: 600, marginBottom: 12 }}>
              <input
                type="checkbox"
                style={{ width: 'auto' }}
                disabled={busy}
                checked={o.pack_leftovers}
                onChange={() => act(() => http.patch(`/orders/${id}`, { pack_leftovers: !o.pack_leftovers }))}
              />
              Pack leftovers to go (adds takeaway box/bag + fee on completion)
            </label>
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
                  <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                    {menu.loading ? (
                      <Spinner />
                    ) : filteredMenu.length ? (
                      filteredMenu.map((mi) => (
                        <div
                          key={mi.id}
                          className="flex between items-center"
                          style={{ padding: '8px 10px', borderTop: '1px solid var(--border)' }}
                        >
                          <span>{mi.name}</span>
                          <span className="flex items-center gap">
                            <span className="muted">{money(priceForType(mi, o.order_type), currency)}</span>
                            <button className="btn sm primary" disabled={busy} onClick={() => addMenuItem(mi)}>+</button>
                          </span>
                        </div>
                      ))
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

          {/* Totals */}
          <table style={{ marginTop: 10 }}>
            <tbody>
              <Row label="Subtotal" value={money(o.subtotal, currency)} />
              {Number(o.extra_fee) > 0 && <Row label="Extra fee" value={money(o.extra_fee, currency)} />}
              {Number(o.service_charge) > 0 && <Row label="Service charge" value={money(o.service_charge, currency)} />}
              {Number(o.discount) > 0 && <Row label="Discount" value={`- ${money(o.discount, currency)}`} />}
              {Number(o.vat) > 0 && <Row label="VAT" value={money(o.vat, currency)} />}
              <Row label={<strong>Total</strong>} value={<strong>{money(o.total, currency)}</strong>} />
              {paid > 0 && <Row label="Paid" value={money(paid, currency)} />}
              {paid > 0 && <Row label="Balance" value={money(remaining, currency)} />}
            </tbody>
          </table>

          {/* Payments */}
          {o.payments.length > 0 && (
            <div className="mt">
              <label>Payments</label>
              {o.payments.map((p) => (
                <div key={p.id} className="flex between">
                  <span>{p.method}</span>
                  <span>{money(p.amount, currency)}</span>
                </div>
              ))}
            </div>
          )}

          {isOpen && (
            <>
              <div className="inline mt">
                <div style={{ flex: 2 }}>
                  <label>Payment method</label>
                  <select value={method} onChange={(e) => setMethod(e.target.value)}>
                    <option value="">—</option>
                    {methods.data?.map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>
                </div>
                <div style={{ flex: 1 }}>
                  <label>Amount</label>
                  <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} />
                </div>
                <button
                  className="btn"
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
                  Add payment
                </button>
              </div>

              {!fullyPaid && o.items.length > 0 && (
                <div className="muted mt">
                  Record payment covering the total ({money(remaining, currency)} left) to complete.
                </div>
              )}

              <div className="btn-row mt">
                <button
                  className="btn success"
                  disabled={busy || o.items.length === 0 || !fullyPaid}
                  onClick={() => act(() => http.post(`/orders/${id}/complete`))}
                >
                  Complete order
                </button>
                <button
                  className="btn danger"
                  disabled={busy}
                  onClick={() => {
                    const reason = prompt('Reason for cancelling?');
                    if (reason) act(() => http.post(`/orders/${id}/cancel`, { reason }));
                  }}
                >
                  Cancel order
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

function Row({ label, value }) {
  return (
    <tr>
      <td style={{ border: 'none' }}>{label}</td>
      <td className="num" style={{ border: 'none' }}>{value}</td>
    </tr>
  );
}
