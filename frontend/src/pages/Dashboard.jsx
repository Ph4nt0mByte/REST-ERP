import { useFetch } from '../hooks/useFetch';
import { Spinner, Alert, Empty } from '../components/ui';
import { money, num, today } from '../lib/format';
import { useAuth } from '../context/AuthContext';

export default function Dashboard() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const day = today();

  const summary = useFetch(`/reports/daily-summary?from=${day}&to=${day}`, [day]);
  const lowStock = useFetch('/reports/low-stock', []);
  const recent = useFetch('/orders?limit=8', []);

  const s = summary.data?.[0] || {};

  return (
    <>
      <div className="grid cols-4">
        <Stat label="Sales today" value={money(s.sales, currency)} />
        <Stat label="Orders today" value={num(s.orders_count || 0, 0)} />
        <Stat label="Food + packaging cost" value={money((Number(s.food_cost||0) + Number(s.packaging_cost||0)), currency)} />
        <Stat label="Estimated profit" value={money(s.estimated_profit, currency)} />
      </div>

      <div className="grid cols-2 mt">
        <div className="card">
          <h3>Low stock alerts</h3>
          {lowStock.loading ? (
            <Spinner />
          ) : lowStock.error ? (
            <Alert>{lowStock.error}</Alert>
          ) : lowStock.data?.length ? (
            <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Current</th>
                  <th className="num">Minimum</th>
                </tr>
              </thead>
              <tbody>
                {lowStock.data.map((i) => (
                  <tr key={i.stock_item_id}>
                    <td>{i.name}</td>
                    <td className="num" style={{ color: 'var(--red)', fontWeight: 600 }}>
                      {num(i.current_qty)} {i.unit_code}
                    </td>
                    <td className="num">{num(i.min_qty)} {i.unit_code}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          ) : (
            <Empty>All items above their minimum. 🎉</Empty>
          )}
        </div>

        <div className="card">
          <h3>Recent orders</h3>
          {recent.loading ? (
            <Spinner />
          ) : recent.data?.length ? (
            <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {recent.data.map((o) => (
                  <tr key={o.id}>
                    <td>#{o.ticket_no}</td>
                    <td>{o.order_type.replace('_', ' ')}</td>
                    <td>{o.status}</td>
                    <td className="num">{money(o.total, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          ) : (
            <Empty>No orders yet.</Empty>
          )}
        </div>
      </div>
    </>
  );
}

function Stat({ label, value }) {
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
    </div>
  );
}
