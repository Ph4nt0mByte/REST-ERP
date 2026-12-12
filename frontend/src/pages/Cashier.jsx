import { useMemo, useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { Spinner, Alert, Empty, Badge } from '../components/ui';
import { NewOrderModal, OrderDetailModal, tableLabel } from '../components/OrderModals';
import { money, dateTime, today } from '../lib/format';
import { useAuth } from '../context/AuthContext';

// A focused point-of-sale screen for cashiers: the tables, the open orders to
// collect on, and a running total for the day. Owners/managers can use it too.
export default function Cashier() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const day = today();

  const [creating, setCreating] = useState(false);
  const [newTableId, setNewTableId] = useState(null);
  const [openId, setOpenId] = useState(null);

  const tables = useFetch('/dining-tables', []);
  const staff = useFetch('/staff?is_active=true&limit=200', []);
  const openOrders = useFetch('/orders?status=open&limit=500', []);
  const todays = useFetch(`/orders?business_date=${day}&limit=200`, [day]);

  function refreshAll() {
    openOrders.reload();
    todays.reload();
  }

  const staffMap = useMemo(
    () => Object.fromEntries((staff.data || []).map((s) => [s.id, s.full_name])),
    [staff.data]
  );
  const heldByTable = useMemo(() => {
    const m = new Map();
    for (const o of openOrders.data || []) if (o.table_id) m.set(o.table_id, o);
    return m;
  }, [openOrders.data]);

  const completedToday = (todays.data || []).filter((o) => o.status === 'completed');
  const openToday = (todays.data || []).filter((o) => o.status === 'open');
  const salesToday = completedToday.reduce((s, o) => s + Number(o.total), 0);

  function startNewOrder(tableId = null) {
    setNewTableId(tableId);
    setCreating(true);
  }

  return (
    <>
      <div className="grid cols-3">
        <div className="stat">
          <div className="label">Sales today</div>
          <div className="value">{money(salesToday, currency)}</div>
        </div>
        <div className="stat">
          <div className="label">Open orders</div>
          <div className="value">{openToday.length}</div>
        </div>
        <div className="stat">
          <div className="label">Completed today</div>
          <div className="value">{completedToday.length}</div>
        </div>
      </div>

      {/* Tables */}
      <div className="card mt">
        <div className="flex between items-center" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>Tables</h3>
          <button className="btn primary" onClick={() => startNewOrder(null)}>+ New order</button>
        </div>
        {tables.loading ? (
          <Spinner />
        ) : tables.data?.length ? (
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
                  <small>{held ? `hold · #${held.ticket_no}` : 'free'}</small>
                  {waiter && <small className="chip-waiter">🧑‍🍳 {waiter}</small>}
                </button>
              );
            })}
          </div>
        ) : (
          <Empty>No tables yet — ask the owner to add them under Team &amp; access.</Empty>
        )}
      </div>

      {/* Orders still open — the cashier's to-collect list */}
      <div className="card mt">
        <h3 style={{ marginTop: 0 }}>To collect ({openToday.length})</h3>
        {todays.loading ? (
          <Spinner />
        ) : todays.error ? (
          <Alert>{todays.error}</Alert>
        ) : openToday.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Type</th>
                  <th>Customer / Table</th>
                  <th>Served by</th>
                  <th className="num">Total</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {openToday.map((o) => (
                  <tr key={o.id} style={{ cursor: 'pointer' }} onClick={() => setOpenId(o.id)}>
                    <td>#{o.ticket_no}</td>
                    <td>{o.order_type.replace('_', ' ')}</td>
                    <td>{o.customer_name || (o.table_id ? tableLabel(tables.data, o.table_id) : '—')}</td>
                    <td className="muted">{o.waiter_id ? staffMap[o.waiter_id] || '—' : '—'}</td>
                    <td className="num">{money(o.total, currency)}</td>
                    <td className="muted">{dateTime(o.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>Nothing to collect right now. 🎉</Empty>
        )}
      </div>

      {/* Completed today */}
      {completedToday.length > 0 && (
        <div className="card mt">
          <h3 style={{ marginTop: 0 }}>Completed today ({completedToday.length})</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Type</th>
                  <th>Served by</th>
                  <th>Status</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {completedToday.map((o) => (
                  <tr key={o.id} style={{ cursor: 'pointer' }} onClick={() => setOpenId(o.id)}>
                    <td>#{o.ticket_no}</td>
                    <td>{o.order_type.replace('_', ' ')}</td>
                    <td className="muted">{o.waiter_id ? staffMap[o.waiter_id] || '—' : '—'}</td>
                    <td><Badge status={o.status} /></td>
                    <td className="num">{money(o.total, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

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
            setOpenId(id);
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
