import { useMemo, useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { Spinner, Alert, Empty, Badge } from '../components/ui';
import { OrderDetailModal, tableLabel } from '../components/OrderModals';
import { money, dateTime } from '../lib/format';
import { useAuth } from '../context/AuthContext';

// A read-only history of every order across all days, newest first, with a
// "Show more" that pages in another batch. Click a row to see the full order.
export default function History() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const [status, setStatus] = useState('');
  const [limit, setLimit] = useState(25);
  const [openId, setOpenId] = useState(null);

  const q = `/orders?limit=${limit}${status ? `&status=${status}` : ''}`;
  const orders = useFetch(q, [limit, status]);
  const tables = useFetch('/dining-tables', []);
  const staff = useFetch('/staff?is_active=true&limit=200', []);

  const staffMap = useMemo(
    () => Object.fromEntries((staff.data || []).map((s) => [s.id, s.full_name])),
    [staff.data]
  );

  const rows = orders.data || [];
  const canLoadMore = rows.length >= limit;

  return (
    <>
      <div className="card">
        <div className="flex between items-center" style={{ marginBottom: 16 }}>
          <div>
            <h3 style={{ margin: 0 }}>Order history</h3>
            <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
              Every order, newest first. Click one to see the details.
            </div>
          </div>
          <div>
            <label>Status</label>
            <select value={status} onChange={(e) => { setStatus(e.target.value); setLimit(25); }}>
              <option value="">All</option>
              <option value="open">Open</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        {orders.loading && rows.length === 0 ? (
          <Spinner />
        ) : orders.error ? (
          <Alert>{orders.error}</Alert>
        ) : rows.length ? (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>#</th>
                    <th>Type</th>
                    <th>Customer / Table</th>
                    <th>Served by</th>
                    <th>Status</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((o) => (
                    <tr key={o.id} style={{ cursor: 'pointer' }} onClick={() => setOpenId(o.id)}>
                      <td className="muted">{dateTime(o.created_at)}</td>
                      <td>#{o.ticket_no}</td>
                      <td>{o.order_type.replace('_', ' ')}</td>
                      <td>{o.customer_name || (o.table_id ? tableLabel(tables.data, o.table_id) : '—')}</td>
                      <td className="muted">{o.waiter_id ? staffMap[o.waiter_id] || '—' : '—'}</td>
                      <td><Badge status={o.status} /></td>
                      <td className="num">{money(o.total, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {canLoadMore && (
              <div className="flex" style={{ justifyContent: 'center', marginTop: 16 }}>
                <button className="btn" disabled={orders.loading} onClick={() => setLimit((n) => n + 25)}>
                  {orders.loading ? 'Loading…' : 'Show more'}
                </button>
              </div>
            )}
          </>
        ) : (
          <Empty>No orders yet.</Empty>
        )}
      </div>

      {openId && (
        <OrderDetailModal
          id={openId}
          currency={currency}
          onClose={() => setOpenId(null)}
          onChanged={() => orders.reload()}
        />
      )}
    </>
  );
}
