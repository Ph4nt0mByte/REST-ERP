import { useMemo, useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { Spinner, Alert, Empty, Badge } from '../components/ui';
import { NewOrderModal, OrderDetailModal, tableLabel } from '../components/OrderModals';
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
  const staff = useFetch('/staff?is_active=true&limit=200', []);
  // Open orders across all days → used to know which tables are currently held.
  const openOrders = useFetch('/orders?status=open&limit=500', []);

  function refreshAll() {
    orders.reload();
    openOrders.reload();
  }

  const staffMap = useMemo(
    () => Object.fromEntries((staff.data || []).map((s) => [s.id, s.full_name])),
    [staff.data]
  );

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
              const waiter = t.waiter_id ? staffMap[t.waiter_id] : null;
              return (
                <button
                  key={t.id}
                  className={`table-chip ${held ? 'hold' : 'open'}`}
                  onClick={() => (held ? setOpenId(held.id) : startNewOrder(t.id))}
                >
                  {t.label}
                  <small>{held ? `hold · #${held.ticket_no}` : 'open'}</small>
                  {waiter && <small className="chip-waiter">🧑‍🍳 {waiter}</small>}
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
                <th>Served by</th>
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
                  <td className="muted">{o.waiter_id ? staffMap[o.waiter_id] || '—' : '—'}</td>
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
