import { useMemo, useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Empty, Modal, Field } from '../components/ui';
import { money, num } from '../lib/format';
import { useAuth } from '../context/AuthContext';

export default function Menu() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const items = useFetch('/menu-items?limit=200', []);
  const categories = useFetch('/menu-categories', []);
  const costs = useFetch('/reports/menu-cost', []); // recipe_cost + food_cost_percent per item
  const [editing, setEditing] = useState(null); // item or {} for new

  const catName = (id) => categories.data?.find((c) => c.id === id)?.name || '—';
  const costOf = (id) => costs.data?.find((c) => c.menu_item_id === id);

  function closeAndRefresh(reload) {
    setEditing(null);
    if (reload) {
      items.reload();
      costs.reload();
    }
  }

  return (
    <>
      <div className="card">
        <div className="flex between items-center" style={{ marginBottom: 16 }}>
          <h3 style={{ margin: 0 }}>Menu items</h3>
          <button className="btn primary" onClick={() => setEditing({})}>+ New item</button>
        </div>

        {items.loading ? (
          <Spinner />
        ) : items.error ? (
          <Alert>{items.error}</Alert>
        ) : items.data?.length ? (
          <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Category</th>
                <th className="num">Price</th>
                <th className="num">Recipe cost</th>
                <th className="num">Food cost %</th>
                <th>Available</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.data.map((m) => {
                const c = costOf(m.id);
                const hasRecipe = c && Number(c.recipe_cost) > 0;
                const pct = c?.food_cost_percent;
                return (
                  <tr key={m.id}>
                    <td>{m.name}</td>
                    <td className="muted">{catName(m.category_id)}</td>
                    <td className="num">{money(m.price, currency)}</td>
                    <td className="num">
                      {hasRecipe ? money(c.recipe_cost, currency) : <span className="muted">no recipe</span>}
                    </td>
                    <td className="num" style={pctStyle(pct)}>
                      {pct != null ? `${num(pct, 1)}%` : '—'}
                    </td>
                    <td>{m.is_available ? 'Yes' : 'No'}</td>
                    <td className="right">
                      <button className="btn sm" onClick={() => setEditing(m)}>Edit</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        ) : (
          <Empty>No menu items yet.</Empty>
        )}
      </div>

      {editing && (
        <ItemModal
          item={editing}
          categories={categories.data || []}
          currency={currency}
          onCategoriesChanged={categories.reload}
          onClose={() => closeAndRefresh(false)}
          onDone={() => closeAndRefresh(true)}
        />
      )}
    </>
  );
}

// Colour the food-cost % so high cost (thin margin) stands out.
function pctStyle(pct) {
  if (pct == null) return {};
  const n = Number(pct);
  if (n >= 45) return { color: 'var(--red)', fontWeight: 600 };
  if (n >= 30) return { color: 'var(--amber, #b7791f)', fontWeight: 600 };
  return { color: 'var(--green, #2f855a)', fontWeight: 600 };
}

/**
 * A menu item is registered in a fixed two-step path:
 *   1. Details  – name, category, price.
 *   2. Ingredients – which stock items it uses and how much (with units).
 * For a NEW item the item row must be saved first (it gives the id the
 * ingredient lines hang off), so the Ingredients step unlocks after step 1.
 */
function ItemModal({ item, categories, currency, onCategoriesChanged, onClose, onDone }) {
  const [savedId, setSavedId] = useState(item.id || null);
  const [step, setStep] = useState('details'); // 'details' | 'recipe'
  const isNew = !item.id;

  // Categories are open-ended: the user can add new ones inline without
  // leaving the form. `extraCats` holds ones created during this session so
  // they show up immediately, even before the parent list reloads.
  const [extraCats, setExtraCats] = useState([]);
  const [catMode, setCatMode] = useState('pick'); // 'pick' | 'add'
  const [newCat, setNewCat] = useState('');
  const [catBusy, setCatBusy] = useState(false);

  const allCats = useMemo(() => {
    const seen = new Set();
    return [...categories, ...extraCats].filter((c) => !seen.has(c.id) && seen.add(c.id));
  }, [categories, extraCats]);

  async function addCategory() {
    const name = newCat.trim();
    if (!name) return;
    setError(null);
    setCatBusy(true);
    try {
      const created = await http.post('/menu-categories', { name });
      setExtraCats((prev) => [...prev, created]);
      setForm((f) => ({ ...f, category_id: created.id }));
      setNewCat('');
      setCatMode('pick');
      onCategoriesChanged?.();
    } catch (e) {
      setError(e.friendlyMessage);
    } finally {
      setCatBusy(false);
    }
  }

  const [form, setForm] = useState({
    name: item.name || '',
    category_id: item.category_id || '',
    price: item.price ?? '',
    takeaway_price: item.takeaway_price ?? '',
    is_available: item.is_available ?? true,
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function saveDetails() {
    setError(null);
    setBusy(true);
    const payload = {
      name: form.name,
      category_id: form.category_id || null,
      price: Number(form.price),
      takeaway_price: form.takeaway_price === '' ? null : Number(form.takeaway_price),
      is_available: form.is_available,
    };
    try {
      if (savedId) {
        await http.patch(`/menu-items/${savedId}`, payload);
      } else {
        const created = await http.post('/menu-items', payload);
        setSavedId(created.id);
      }
      setBusy(false);
      setStep('recipe'); // same path every time: details → ingredients
    } catch (e) {
      setError(e.friendlyMessage);
      setBusy(false);
    }
  }

  const detailsValid = form.name.trim() && form.price !== '';

  return (
    <Modal
      title={isNew ? 'New menu item' : `Edit · ${item.name}`}
      onClose={onClose}
      footer={
        step === 'details' ? (
          <>
            <button className="btn" onClick={onClose}>Cancel</button>
            <button className="btn primary" disabled={busy || !detailsValid} onClick={saveDetails}>
              {busy ? 'Saving…' : savedId ? 'Save & edit ingredients →' : 'Save & add ingredients →'}
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={() => setStep('details')}>← Back to details</button>
            <button className="btn primary" onClick={onDone}>Done</button>
          </>
        )
      }
    >
      <Stepper step={step} savedId={savedId} onGo={(s) => (s === 'details' || savedId) && setStep(s)} />
      <Alert>{error}</Alert>

      {step === 'details' ? (
        <>
          <Field label="Name">
            <input
              value={form.name}
              placeholder="e.g. Cheeseburger"
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </Field>
          <Field label="Category">
            {catMode === 'add' ? (
              <div className="inline" style={{ alignItems: 'center' }}>
                <input
                  autoFocus
                  placeholder="New category name"
                  value={newCat}
                  onChange={(e) => setNewCat(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addCategory()}
                />
                <button className="btn primary" disabled={catBusy || !newCat.trim()} onClick={addCategory}>
                  {catBusy ? 'Adding…' : 'Add'}
                </button>
                <button className="btn" onClick={() => { setCatMode('pick'); setNewCat(''); }}>Cancel</button>
              </div>
            ) : (
              <select
                value={form.category_id}
                onChange={(e) =>
                  e.target.value === '__new__'
                    ? setCatMode('add')
                    : setForm({ ...form, category_id: e.target.value })
                }
              >
                <option value="">—</option>
                {allCats.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
                <option value="__new__">➕ Add new category…</option>
              </select>
            )}
          </Field>
          <div className="inline">
            <Field label="Price">
              <input type="number" min="0" step="0.01" value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })} />
            </Field>
            <Field label="Takeaway price (optional)">
              <input type="number" min="0" step="0.01" value={form.takeaway_price}
                onChange={(e) => setForm({ ...form, takeaway_price: e.target.value })} />
            </Field>
          </div>
          <label className="flex items-center gap" style={{ fontWeight: 600 }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={form.is_available}
              onChange={(e) => setForm({ ...form, is_available: e.target.checked })} />
            Available
          </label>
        </>
      ) : (
        <RecipeEditor menuItemId={savedId} price={Number(form.price) || 0} currency={currency} />
      )}
    </Modal>
  );
}

function Stepper({ step, savedId, onGo }) {
  const dot = (active) => ({
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    width: 22, height: 22, borderRadius: '50%', fontSize: 12, fontWeight: 700,
    background: active ? 'var(--accent, #3b82f6)' : 'var(--border, #ddd)',
    color: active ? '#fff' : 'var(--text-muted)',
  });
  const link = (active) => ({
    cursor: 'pointer', fontWeight: 600,
    color: active ? 'var(--text, #1a1a1a)' : 'var(--text-muted)',
  });
  return (
    <div className="flex items-center gap" style={{ marginBottom: 14 }}>
      <span onClick={() => onGo('details')} style={link(step === 'details')} className="flex items-center gap">
        <span style={dot(step === 'details')}>1</span> Details
      </span>
      <span className="muted">→</span>
      <span
        onClick={() => onGo('recipe')}
        style={{ ...link(step === 'recipe'), cursor: savedId ? 'pointer' : 'not-allowed', opacity: savedId ? 1 : 0.5 }}
        className="flex items-center gap"
        title={savedId ? '' : 'Save the details first'}
      >
        <span style={dot(step === 'recipe')}>2</span> Ingredients
      </span>
    </div>
  );
}

/**
 * Ingredients / recipe for one menu item. Each line = one stock item + how much
 * it uses, in any unit sharing the stock item's base (e.g. grams for a kg item).
 * Whatever is listed here is deducted from stock automatically each time the
 * menu item is ordered. New ingredients can be created inline. The cost shown
 * is a CLOSE REFERENCE from the ingredient's average purchase cost.
 */
function RecipeEditor({ menuItemId, price, currency }) {
  const UNIT_CODES = ['g', 'kg', 'ml', 'l', 'pcs'];

  const lines = useFetch(`/recipes?menu_item_id=${menuItemId}`, [menuItemId]);
  const stock = useFetch('/stock-items?limit=300&is_active=true', []);
  const units = useFetch('/units', []);

  // Ingredients created inline during this session, shown immediately.
  const [extraStock, setExtraStock] = useState([]);

  const unitMap = useMemo(
    () => Object.fromEntries((units.data || []).map((u) => [u.code, u])),
    [units.data]
  );
  const allStock = useMemo(() => {
    const seen = new Set();
    return [...(stock.data || []), ...extraStock].filter((s) => !seen.has(s.id) && seen.add(s.id));
  }, [stock.data, extraStock]);
  const stockMap = useMemo(() => Object.fromEntries(allStock.map((s) => [s.id, s])), [allStock]);
  // Ingredients & drinks can go in a recipe; packaging is handled separately.
  const ingredientChoices = useMemo(() => allStock.filter((s) => s.kind !== 'packaging'), [allStock]);

  const [draft, setDraft] = useState({ stock_item_id: '', qty: '', unit_code: 'g' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  // Inline "new ingredient" mini-form: null, or { name, unit_code }.
  const [newIng, setNewIng] = useState(null);
  const [ingBusy, setIngBusy] = useState(false);

  // Units a line may use: only those sharing the stock item's base unit, so the
  // amount always converts cleanly (grams↔kg, ml↔litre, pcs).
  function unitOptions(stockItemId) {
    const si = stockMap[stockItemId];
    const base = si && unitMap[si.unit_code]?.base_code;
    if (!base) return UNIT_CODES;
    return (units.data || []).filter((u) => u.base_code === base).map((u) => u.code);
  }

  function estLineCost(line) {
    const si = stockMap[line.stock_item_id];
    const fu = unitMap[line.unit_code];
    const su = si && unitMap[si.unit_code];
    if (!si || !fu || !su || fu.base_code !== su.base_code) return null;
    const qtyInStockUnit = (Number(line.qty) * Number(fu.to_base_factor)) / Number(su.to_base_factor);
    return qtyInStockUnit * Number(si.avg_unit_cost);
  }

  const totalCost = (lines.data || []).reduce((sum, l) => sum + (estLineCost(l) || 0), 0);
  const foodPct = price > 0 ? (totalCost / price) * 100 : null;

  function pickIngredient(val) {
    if (val === '__new__') {
      setNewIng({ name: '', unit_code: 'g' });
      return;
    }
    const si = stockMap[val];
    setDraft({ ...draft, stock_item_id: val, unit_code: si?.unit_code || 'g' });
  }

  async function createIngredient() {
    const name = newIng.name.trim();
    if (!name) return;
    setError(null);
    setIngBusy(true);
    try {
      const created = await http.post('/stock-items', {
        name,
        unit_code: newIng.unit_code,
        kind: 'ingredient',
      });
      setExtraStock((prev) => [...prev, created]);
      setDraft((d) => ({ ...d, stock_item_id: created.id, unit_code: created.unit_code }));
      setNewIng(null);
      stock.reload();
    } catch (e) {
      setError(e.friendlyMessage);
    } finally {
      setIngBusy(false);
    }
  }

  async function addLine() {
    if (!draft.stock_item_id || draft.qty === '' || !draft.unit_code) return;
    setError(null);
    setBusy(true);
    try {
      await http.post('/recipes', {
        menu_item_id: menuItemId,
        stock_item_id: draft.stock_item_id,
        qty: Number(draft.qty),
        unit_code: draft.unit_code,
      });
      setDraft({ stock_item_id: '', qty: '', unit_code: 'g' });
      lines.reload();
    } catch (e) {
      setError(e.friendlyMessage);
    } finally {
      setBusy(false);
    }
  }

  async function removeLine(id) {
    setError(null);
    try {
      await http.del(`/recipes/${id}`);
      lines.reload();
    } catch (e) {
      setError(e.friendlyMessage);
    }
  }

  if (stock.loading || units.loading) return <Spinner />;

  const draftUnits = draft.stock_item_id ? unitOptions(draft.stock_item_id) : UNIT_CODES;

  return (
    <>
      <Alert>{error || stock.error || units.error}</Alert>

      {lines.loading ? (
        <Spinner />
      ) : lines.data?.length ? (
        <table>
          <thead>
            <tr>
              <th>Ingredient</th>
              <th className="num">Amount</th>
              <th className="num">Est. cost</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {lines.data.map((l) => {
              const si = stockMap[l.stock_item_id];
              const c = estLineCost(l);
              return (
                <tr key={l.id}>
                  <td>{si?.name || <span className="muted">unknown</span>}</td>
                  <td className="num">{num(l.qty)} {l.unit_code}</td>
                  <td className="num">{c != null ? money(c, currency) : '—'}</td>
                  <td className="right">
                    <button className="btn sm" onClick={() => removeLine(l.id)}>Remove</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2} className="right" style={{ fontWeight: 600 }}>Estimated recipe cost</td>
              <td className="num" style={{ fontWeight: 700 }}>{money(totalCost, currency)}</td>
              <td></td>
            </tr>
            {foodPct != null && (
              <tr>
                <td colSpan={2} className="right muted">Food cost vs price ({money(price, currency)})</td>
                <td className="num" style={pctStyle(foodPct)}>{num(foodPct, 1)}%</td>
                <td></td>
              </tr>
            )}
          </tfoot>
        </table>
      ) : (
        <Empty>No ingredients yet — add the first one below.</Empty>
      )}

      {/* Add-ingredient panel — the standard path for every new line */}
      <div className="card" style={{ marginTop: 14, background: 'var(--bg-subtle, #fafafa)' }}>
        <strong style={{ display: 'block', marginBottom: 10 }}>Add ingredient</strong>

        {newIng ? (
          <div className="inline" style={{ alignItems: 'flex-end' }}>
            <Field label="New ingredient name">
              <input
                autoFocus
                placeholder="e.g. Cheddar cheese"
                value={newIng.name}
                onChange={(e) => setNewIng({ ...newIng, name: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && createIngredient()}
              />
            </Field>
            <Field label="Stored in">
              <select value={newIng.unit_code} onChange={(e) => setNewIng({ ...newIng, unit_code: e.target.value })}>
                {UNIT_CODES.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </Field>
            <button className="btn primary" disabled={ingBusy || !newIng.name.trim()} onClick={createIngredient}>
              {ingBusy ? 'Creating…' : 'Create'}
            </button>
            <button className="btn" onClick={() => setNewIng(null)}>Cancel</button>
          </div>
        ) : (
          <>
            <div className="inline" style={{ alignItems: 'flex-end' }}>
              <Field label="Ingredient">
                <select value={draft.stock_item_id} onChange={(e) => pickIngredient(e.target.value)}>
                  <option value="">Select…</option>
                  {ingredientChoices.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                  <option value="__new__">➕ Add new ingredient…</option>
                </select>
              </Field>
              <Field label="Amount">
                <input type="number" min="0" step="0.0001" style={{ width: 90 }} value={draft.qty}
                  onChange={(e) => setDraft({ ...draft, qty: e.target.value })} />
              </Field>
              <Field label="Unit">
                <select value={draft.unit_code} onChange={(e) => setDraft({ ...draft, unit_code: e.target.value })}>
                  {draftUnits.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </Field>
              <button
                className="btn primary"
                disabled={busy || !draft.stock_item_id || draft.qty === ''}
                onClick={addLine}
              >
                {busy ? 'Adding…' : '+ Add'}
              </button>
            </div>
            <p className="muted" style={{ margin: '10px 2px 0', fontSize: 13 }}>
              Each ingredient added here is taken out of stock automatically whenever this item is ordered.
              Costs are a close reference from each ingredient's average purchase price — not exact.
            </p>
          </>
        )}
      </div>
    </>
  );
}
