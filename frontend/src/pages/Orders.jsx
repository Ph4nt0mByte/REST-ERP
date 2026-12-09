import { useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Empty, Badge, Modal, Field } from '../components/ui';
import { money, dateTime, today } from '../lib/format';
import { useAuth } from '../context/AuthContext';

export default function Orders() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const [status, setStatus] = useState('');
  const [day, setDay] = useState(today());
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState(null);

  const q = `/orders?business_date=${day}${status ? `&status=${status}` : ''}&limit=100`;
  const orders = useFetch(q, [day, status]);

  function refresh() {
    orders.reload();
  }

  return (
    <>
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
          <button className="btn primary" onClick={() => setCreating(true)}>
            + New order
          </button>
        </div>

        {orders.loading ? (
          <Spinner />
        ) : orders.error ? (
          <Alert>{orders.error}</Alert>
        ) : orders.data?.length ? (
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
                  <td>{o.customer_name || (o.table_id ? 'Table' : '—')}</td>
                  <td><Badge status={o.status} /></td>
                  <td className="num">{money(o.total, currency)}</td>
                  <td className="muted">{dateTime(o.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>No orders for this day.</Empty>
        )}
      </div>

      {creating && (
        <NewOrderModal
          currency={currency}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            refresh();
            setOpenId(id);
          }}
        />
      )}

      {openId && (
        <OrderDetailModal
          id={openId}
          currency={currency}
          onClose={() => setOpenId(null)}
          onChanged={refresh}
        />
      )}
    </>
  );
}

function NewOrderModal({ onClose, onCreated, currency }) {
  const menu = useFetch('/menu-items?is_available=true&limit=200', []);
  const tables = useFetch('/dining-tables', []);
  const [orderType, setOrderType] = useState('dine_in');
  const [tableId, setTableId] = useState('');
  const [customer, setCustomer] = useState('');
  const [cart, setCart] = useState([]); // { menu_item_id, name, price, qty }
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  function add(mi) {
    setCart((c) => {
      const found = c.find((x) => x.menu_item_id === mi.id);
      if (found) return c.map((x) => (x.menu_item_id === mi.id ? { ...x, qty: x.qty + 1 } : x));
      const price = orderType !== 'dine_in' && mi.takeaway_price != null ? mi.takeaway_price : mi.price;
      return [...c, { menu_item_id: mi.id, name: mi.name, price: Number(price), qty: 1 }];
    });
  }
  function setQty(id, qty) {
    setCart((c) => c.map((x) => (x.menu_item_id === id ? { ...x, qty } : x)).filter((x) => x.qty > 0));
  }

  const subtotal = cart.reduce((s, x) => s + x.price * x.qty, 0);

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      const order = await http.post('/orders', {
        order_type: orderType,
        table_id: orderType === 'dine_in' && tableId ? tableId : null,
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
          <button className="btn primary" disabled={busy || cart.length === 0} onClick={submit}>
            {busy ? 'Creating…' : `Create · ${money(subtotal, currency)}`}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <div className="inline" style={{ marginBottom: 12 }}>
        <div style={{ flex: 1 }}>
          <label>Order type</label>
          <select value={orderType} onChange={(e) => setOrderType(e.target.value)}>
            <option value="dine_in">Dine-in</option>
            <option value="takeaway">Takeaway</option>
            <option value="delivery">Delivery</option>
          </select>
        </div>
        {orderType === 'dine_in' ? (
          <div style={{ flex: 1 }}>
            <label>Table</label>
            <select value={tableId} onChange={(e) => setTableId(e.target.value)}>
              <option value="">—</option>
              {tables.data?.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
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

      <label>Menu</label>
      <div style={{ maxHeight: 160, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8, padding: 6, marginBottom: 12 }}>
        {menu.loading ? (
          <Spinner />
        ) : (
          menu.data?.map((mi) => (
            <div key={mi.id} className="flex between items-center" style={{ padding: '6px 8px' }}>
              <span>{mi.name}</span>
              <span className="flex items-center gap">
                <span className="muted">{money(mi.price, currency)}</span>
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
                  <input
                    type="number"
                    min="0"
                    value={x.qty}
                    onChange={(e) => setQty(x.menu_item_id, Number(e.target.value))}
                  />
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

function OrderDetailModal({ id, onClose, onChanged, currency }) {
  const order = useFetch(`/orders/${id}`, [id]);
  const methods = useFetch('/payment-methods?is_active=true', []);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pay, setPay] = useState({ payment_method_id: '', amount: '' });

  const o = order.data;

  async function act(fn) {
    setError(null);
    setBusy(true);
    try {
      await fn();
      order.reload();
      onChanged();
    } catch (e) {
      setError(e.friendlyMessage);
    } finally {
      setBusy(false);
    }
  }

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

          <table>
            <thead>
              <tr><th>Item</th><th className="num">Qty</th><th className="num">Total</th></tr>
            </thead>
            <tbody>
              {o.items.map((it) => (
                <tr key={it.id}>
                  <td>{it.name}</td>
                  <td className="num">{it.qty}</td>
                  <td className="num">{money(it.line_total, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <table style={{ marginTop: 10 }}>
            <tbody>
              <Row label="Subtotal" value={money(o.subtotal, currency)} />
              {Number(o.extra_fee) > 0 && <Row label="Extra fee" value={money(o.extra_fee, currency)} />}
              {Number(o.service_charge) > 0 && <Row label="Service charge" value={money(o.service_charge, currency)} />}
              {Number(o.discount) > 0 && <Row label="Discount" value={`- ${money(o.discount, currency)}`} />}
              {Number(o.vat) > 0 && <Row label="VAT" value={money(o.vat, currency)} />}
              <Row label={<strong>Total</strong>} value={<strong>{money(o.total, currency)}</strong>} />
            </tbody>
          </table>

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

          {o.status === 'open' && (
            <>
              <div className="inline mt">
                <div style={{ flex: 2 }}>
                  <label>Payment method</label>
                  <select
                    value={pay.payment_method_id}
                    onChange={(e) => setPay({ ...pay, payment_method_id: e.target.value })}
                  >
                    <option value="">—</option>
                    {methods.data?.map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </select>
                </div>
                <div style={{ flex: 1 }}>
                  <label>Amount</label>
                  <input
                    type="number"
                    value={pay.amount}
                    onChange={(e) => setPay({ ...pay, amount: e.target.value })}
                  />
                </div>
                <button
                  className="btn"
                  disabled={busy || !pay.payment_method_id || !pay.amount}
                  onClick={() =>
                    act(async () => {
                      await http.post(`/orders/${id}/payments`, {
                        payment_method_id: pay.payment_method_id,
                        amount: Number(pay.amount),
                      });
                      setPay({ payment_method_id: '', amount: '' });
                    })
                  }
                >
                  Add
                </button>
              </div>

              <div className="btn-row mt">
                <button
                  className="btn success"
                  disabled={busy}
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
