import { useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Empty, Badge, Modal, Field } from '../components/ui';
import { money, date } from '../lib/format';
import { useAuth } from '../context/AuthContext';

const UNITS = ['kg', 'g', 'l', 'ml', 'pcs'];

export default function Purchases() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const list = useFetch('/purchases?limit=100', []);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);

  async function post(id) {
    setError(null);
    setBusyId(id);
    try {
      await http.post(`/purchases/${id}/post`);
      list.reload();
    } catch (e) {
      setError(e.friendlyMessage);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <div className="card">
        <div className="flex between items-center" style={{ marginBottom: 16 }}>
          <h3 style={{ margin: 0 }}>Purchases</h3>
          <button className="btn primary" onClick={() => setCreating(true)}>+ New purchase</button>
        </div>
        <Alert>{error}</Alert>

        {list.loading ? (
          <Spinner />
        ) : list.data?.length ? (
          <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Invoice</th>
                <th className="num">Total</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((p) => (
                <tr key={p.id}>
                  <td>{date(p.purchase_date)}</td>
                  <td className="muted">{p.invoice_no || '—'}</td>
                  <td className="num">{money(p.total, currency)}</td>
                  <td>{p.is_posted ? <Badge status="completed" /> : <span className="badge open">draft</span>}</td>
                  <td className="right">
                    {!p.is_posted && (
                      <button className="btn sm success" disabled={busyId === p.id} onClick={() => post(p.id)}>
                        {busyId === p.id ? 'Posting…' : 'Post to stock'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        ) : (
          <Empty>No purchases yet.</Empty>
        )}
      </div>

      {creating && (
        <NewPurchaseModal
          currency={currency}
          onClose={() => setCreating(false)}
          onCreated={() => { setCreating(false); list.reload(); }}
        />
      )}
    </>
  );
}

function NewPurchaseModal({ onClose, onCreated, currency }) {
  const stock = useFetch('/stock-items?limit=300', []);
  const suppliers = useFetch('/suppliers', []);
  const [head, setHead] = useState({ supplier_id: '', invoice_no: '' });
  const [lines, setLines] = useState([{ stock_item_id: '', qty: '', unit_code: 'pcs', unit_price: '' }]);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  function setLine(i, patch) {
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }
  const addLine = () => setLines((ls) => [...ls, { stock_item_id: '', qty: '', unit_code: 'pcs', unit_price: '' }]);
  const removeLine = (i) => setLines((ls) => ls.filter((_, idx) => idx !== i));

  const total = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.unit_price) || 0), 0);
  const valid = lines.every((l) => l.stock_item_id && l.qty && l.unit_price);

  async function save() {
    setError(null);
    setBusy(true);
    try {
      await http.post('/purchases', {
        supplier_id: head.supplier_id || null,
        invoice_no: head.invoice_no || null,
        lines: lines.map((l) => ({
          stock_item_id: l.stock_item_id,
          qty: Number(l.qty),
          unit_code: l.unit_code,
          unit_price: Number(l.unit_price),
        })),
      });
      onCreated();
    } catch (e) {
      setError(e.friendlyMessage);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="New purchase (draft)"
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !valid} onClick={save}>
            {busy ? 'Saving…' : `Save draft · ${money(total, currency)}`}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <div className="inline">
        <Field label="Supplier">
          <select value={head.supplier_id} onChange={(e) => setHead({ ...head, supplier_id: e.target.value })}>
            <option value="">—</option>
            {suppliers.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Invoice #">
          <input value={head.invoice_no} onChange={(e) => setHead({ ...head, invoice_no: e.target.value })} />
        </Field>
      </div>

      <label>Lines</label>
      {lines.map((l, i) => (
        <div key={i} className="inline" style={{ marginBottom: 8 }}>
          <div style={{ flex: 2 }}>
            <select value={l.stock_item_id} onChange={(e) => setLine(i, { stock_item_id: e.target.value })}>
              <option value="">Select item…</option>
              {stock.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div style={{ width: 80 }}>
            <input type="number" placeholder="Qty" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} />
          </div>
          <div style={{ width: 80 }}>
            <select value={l.unit_code} onChange={(e) => setLine(i, { unit_code: e.target.value })}>
              {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
          <div style={{ width: 100 }}>
            <input type="number" placeholder="Unit price" value={l.unit_price} onChange={(e) => setLine(i, { unit_price: e.target.value })} />
          </div>
          <button className="btn sm" onClick={() => removeLine(i)} disabled={lines.length === 1}>✕</button>
        </div>
      ))}
      <button className="btn sm" onClick={addLine}>+ Add line</button>
    </Modal>
  );
}
