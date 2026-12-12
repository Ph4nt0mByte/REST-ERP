import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useFetch } from '../hooks/useFetch';
import { Spinner, Alert, Empty, Badge } from '../components/ui';
import { money, num, today } from '../lib/format';
import { useAuth } from '../context/AuthContext';

// Date range options for the headline figures.
const RANGES = [
  { key: 'today', label: 'Today', days: 1 },
  { key: '7d', label: 'Last 7 days', days: 7 },
  { key: '30d', label: 'Last 30 days', days: 30 },
  { key: 'all', label: 'All time', days: null },
];

function rangeFrom(days) {
  if (!days || days <= 1) return today();
  const d = new Date();
  d.setDate(d.getDate() - (days - 1));
  return d.toISOString().slice(0, 10);
}

export default function Dashboard() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const [range, setRange] = useState('today');

  const picked = RANGES.find((r) => r.key === range) || RANGES[0];
  const to = today();
  const from = picked.days ? rangeFrom(picked.days) : null;
  const qs = picked.days ? `?from=${from}&to=${to}` : '';

  const summary = useFetch(`/reports/daily-summary${qs}`, [range]);
  const lowStock = useFetch('/reports/low-stock', []);
  const recent = useFetch('/orders?limit=5', []);

  // Sum the per-day rows into one set of totals for the chosen range.
  const totals = useMemo(() => {
    const rows = summary.data || [];
    const t = { sales: 0, food: 0, packaging: 0, expenses: 0, purchases: 0, orders: 0 };
    for (const r of rows) {
      t.sales += Number(r.sales || 0);
      t.food += Number(r.food_cost || 0);
      t.packaging += Number(r.packaging_cost || 0);
      t.expenses += Number(r.other_expenses || 0);
      t.purchases += Number(r.purchases || 0);
      t.orders += Number(r.orders_count || 0);
    }
    t.cost = t.food + t.packaging + t.expenses;
    t.profit = t.sales - t.cost;
    return t;
  }, [summary.data]);

  return (
    <>
      <div className="range-tabs">
        {RANGES.map((r) => (
          <button
            key={r.key}
            className={`range-tab${range === r.key ? ' active' : ''}`}
            onClick={() => setRange(r.key)}
          >
            {r.label}
          </button>
        ))}
      </div>

      {summary.loading ? (
        <div className="card"><Spinner /></div>
      ) : summary.error ? (
        <div className="card"><Alert>{summary.error}</Alert></div>
      ) : (
        <>
          <div className="grid cols-2">
            <div className="stat big income">
              <div className="label">Total income</div>
              <div className="value">{money(totals.sales, currency)}</div>
              <div className="sub muted">{num(totals.orders, 0)} order{totals.orders === 1 ? '' : 's'}</div>
            </div>
            <div className="stat big cost">
              <div className="label">Total cost</div>
              <div className="value">{money(totals.cost, currency)}</div>
              <div className="sub muted">
                Food {money(totals.food, currency)} · Packaging {money(totals.packaging, currency)} · Expenses {money(totals.expenses, currency)}
              </div>
            </div>
          </div>

          <div className="grid cols-3 mt">
            <Stat label="Profit (estimated)" value={money(totals.profit, currency)}
              tone={totals.profit >= 0 ? 'good' : 'bad'} />
            <Stat label="Orders" value={num(totals.orders, 0)} />
            <Stat label="Spent restocking" value={money(totals.purchases, currency)} />
          </div>
        </>
      )}

      <div className="grid cols-2 mt">
        <div className="card">
          <div className="flex between items-center">
            <h3 style={{ margin: 0 }}>Recent orders</h3>
            <Link to="/history" className="link-btn">Show more →</Link>
          </div>
          {recent.loading ? (
            <Spinner />
          ) : recent.data?.length ? (
            <div className="table-wrap" style={{ marginTop: 8 }}>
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
                      <td><Badge status={o.status} /></td>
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

        <div className="card">
          <h3 style={{ marginTop: 0 }}>Low stock alerts</h3>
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
      </div>
    </>
  );
}

function Stat({ label, value, tone }) {
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className={`value${tone === 'good' ? ' tone-good' : tone === 'bad' ? ' tone-bad' : ''}`}>{value}</div>
    </div>
  );
}
