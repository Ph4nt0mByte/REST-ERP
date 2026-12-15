import { useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { Spinner, Alert, Empty } from '../components/ui';
import { money, num, date, today } from '../lib/format';
import { useAuth } from '../context/AuthContext';

function firstOfMonth() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
}

export default function Reports() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const [from, setFrom] = useState(firstOfMonth());
  const [to, setTo] = useState(today());

  const range = `from=${from}&to=${to}`;
  const summary = useFetch(`/reports/daily-summary?${range}`, [from, to]);
  const itemSales = useFetch(`/reports/item-sales?${range}`, [from, to]);
  const menuCost = useFetch('/reports/menu-cost', []);

  const totals = (summary.data || []).reduce(
    (a, r) => ({
      sales: a.sales + Number(r.sales),
      profit: a.profit + Number(r.estimated_profit),
      purchases: a.purchases + Number(r.purchases),
      expenses: a.expenses + Number(r.other_expenses),
    }),
    { sales: 0, profit: 0, purchases: 0, expenses: 0 }
  );

  return (
    <>
      <div className="card">
        <div className="inline">
          <div><label>From</label><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><label>To</label><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
      </div>

      <div className="grid cols-4 mt">
        <Stat label="Sales" value={money(totals.sales, currency)} />
        <Stat label="Purchases" value={money(totals.purchases, currency)} />
        <Stat label="Other expenses" value={money(totals.expenses, currency)} />
        <Stat label="Est. profit" value={money(totals.profit, currency)} />
      </div>

      <div className="card mt">
        <h3>Daily summary</h3>
        {summary.loading ? <Spinner /> : summary.error ? <Alert>{summary.error}</Alert> : summary.data?.length ? (
          <div className="table-wrap">
          <table className="stack">
            <thead>
              <tr>
                <th>Date</th>
                <th className="num">Orders</th>
                <th className="num">Sales</th>
                <th className="num">Food cost</th>
                <th className="num">Packaging</th>
                <th className="num">Expenses</th>
                <th className="num">Est. profit</th>
              </tr>
            </thead>
            <tbody>
              {summary.data.map((r) => (
                <tr key={r.business_date}>
                  <td data-label="Date">{date(r.business_date)}</td>
                  <td data-label="Orders" className="num">{r.orders_count}</td>
                  <td data-label="Sales" className="num">{money(r.sales, currency)}</td>
                  <td data-label="Food cost" className="num">{money(r.food_cost, currency)}</td>
                  <td data-label="Packaging" className="num">{money(r.packaging_cost, currency)}</td>
                  <td data-label="Expenses" className="num">{money(r.other_expenses, currency)}</td>
                  <td data-label="Est. profit" className="num" style={{ fontWeight: 600 }}>{money(r.estimated_profit, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        ) : <Empty>No data in this range.</Empty>}
      </div>

      <div className="grid cols-2 mt">
        <div className="card">
          <h3>Best sellers</h3>
          {itemSales.loading ? <Spinner /> : itemSales.data?.length ? (
            <div className="table-wrap">
            <table>
              <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Revenue</th></tr></thead>
              <tbody>
                {aggregate(itemSales.data).map((r) => (
                  <tr key={r.name}>
                    <td>{r.name}</td>
                    <td className="num">{num(r.qty, 0)}</td>
                    <td className="num">{money(r.revenue, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          ) : <Empty>No sales yet.</Empty>}
        </div>

        <div className="card">
          <h3>Food cost %</h3>
          {menuCost.loading ? <Spinner /> : menuCost.data?.length ? (
            <div className="table-wrap">
            <table>
              <thead><tr><th>Item</th><th className="num">Recipe cost</th><th className="num">Food %</th></tr></thead>
              <tbody>
                {menuCost.data.map((r) => (
                  <tr key={r.menu_item_id}>
                    <td>{r.name}</td>
                    <td className="num">{money(r.recipe_cost, currency)}</td>
                    <td className="num" style={{ color: Number(r.food_cost_percent) > 40 ? 'var(--red)' : 'inherit' }}>
                      {r.food_cost_percent != null ? `${r.food_cost_percent}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          ) : <Empty>No recipes yet.</Empty>}
        </div>
      </div>
    </>
  );
}

// item-sales is per-day; combine rows across the range by item name.
function aggregate(rows) {
  const map = new Map();
  for (const r of rows) {
    const cur = map.get(r.name) || { name: r.name, qty: 0, revenue: 0 };
    cur.qty += Number(r.qty);
    cur.revenue += Number(r.revenue);
    map.set(r.name, cur);
  }
  return [...map.values()].sort((a, b) => b.qty - a.qty);
}

function Stat({ label, value }) {
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
    </div>
  );
}
