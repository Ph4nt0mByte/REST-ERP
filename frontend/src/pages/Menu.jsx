import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useFetch } from '../hooks/useFetch';
import { http } from '../lib/api';
import { Spinner, Alert, Empty, Modal, Field } from '../components/ui';
import LowStockBanner from '../components/LowStockBanner';
import MeasureInput from '../components/MeasureInput';
import { money, num } from '../lib/format';
import { UNIT_CODES, measureBetween, storedMeasure, shownMeasure, toStockQty } from '../lib/units';
import { useAuth } from '../context/AuthContext';

export default function Menu() {
  const { activeRestaurant } = useAuth();
  const currency = activeRestaurant?.currency || 'ETB';
  const items = useFetch('/menu-items?limit=200', []);
  const categories = useFetch('/menu-categories', []);
  const costs = useFetch('/reports/menu-cost', []); // recipe_cost + food_cost_percent per item
  const avail = useFetch('/reports/menu-availability', []); // stock availability per item
  const [editing, setEditing] = useState(null); // item or {} for new

  const catName = (id) => categories.data?.find((c) => c.id === id)?.name || '—';
  const costOf = (id) => costs.data?.find((c) => c.menu_item_id === id);
  const availOf = (id) => avail.data?.find((a) => a.menu_item_id === id);

  function closeAndRefresh(reload) {
    setEditing(null);
    if (reload) {
      items.reload();
      costs.reload();
      avail.reload();
    }
  }

  return (
    <>
      <LowStockBanner />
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
          <table className="stack">
            <thead>
              <tr>
                <th>Name</th>
                <th>Category</th>
                <th className="num">Price</th>
                <th className="num">Recipe cost</th>
                <th className="num">Food cost %</th>
                <th>Stock</th>
                <th>Available</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.data.map((m) => {
                const c = costOf(m.id);
                const hasRecipe = c && Number(c.recipe_cost) > 0;
                const missingRecipe = !!costs.data && !hasRecipe;
                const pct = c?.food_cost_percent;
                return (
                  <tr key={m.id}>
                    <td data-label="Name">
                      {missingRecipe && <span className="dot-missing" title="No recipe set yet" />}
                      {m.name}
                    </td>
                    <td data-label="Category" className="muted">{catName(m.category_id)}</td>
                    <td data-label="Price" className="num">{money(m.price, currency)}</td>
                    <td data-label="Recipe cost" className="num">
                      {hasRecipe
                        ? money(c.recipe_cost, currency)
                        : <span className="badge missing">No recipe</span>}
                    </td>
                    <td data-label="Food cost %" className="num" style={pctStyle(pct)}>
                      {pct != null ? `${num(pct, 1)}%` : '—'}
                    </td>
                    <td data-label="Stock"><StockStatus a={availOf(m.id)} loading={avail.loading} /></td>
                    <td data-label="Available">{m.is_available ? 'Yes' : 'No'}</td>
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

// Stock availability of a dish, worked out from its recipe vs current stock.
function StockStatus({ a, loading }) {
  if (loading) return <span className="muted">…</span>;
  if (!a || !a.has_recipe) {
    return <span className="badge gray" title="No recipe — stock isn't tracked for this item">Not tracked</span>;
  }
  if (!a.makeable) {
    return (
      <span className="badge cancelled" title={`Not enough: ${a.out_names.join(', ')}`}>
        ⛔ Out of stock
      </span>
    );
  }
  if (a.low) {
    return (
      <span className="badge open" title={`Running low: ${a.low_names.join(', ')}`}>
        ⚠ Low ({a.low_names.length})
      </span>
    );
  }
  return (
    <span className="badge completed" title={a.servings != null ? `About ${a.servings} servings left` : ''}>
      In stock{a.servings != null ? ` · ~${a.servings}` : ''}
    </span>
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

  // The recipe step keeps a "draft" ingredient row that is only saved when the
  // user presses "+ Add". First-time users often fill that row and press Done
  // instead — so before leaving the step we flush any complete row, and stop
  // (with a message) if the row was started but left incomplete.
  const recipeRef = useRef(null);

  async function leaveRecipe(after) {
    const res = recipeRef.current ? await recipeRef.current.flush() : 'empty';
    if (res === 'incomplete' || res === 'failed') return; // keep the modal open
    after();
  }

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
            <button className="btn" onClick={() => leaveRecipe(() => setStep('details'))}>← Back to details</button>
            <button className="btn primary" onClick={() => leaveRecipe(onDone)}>Done</button>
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
            <Field label="Price (dine-in)">
              <input type="number" min="0" step="0.01" value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })} />
            </Field>
            <Field label="Takeaway add-on (packaging)">
              <input type="number" min="0" step="0.01" placeholder="0" value={form.takeaway_price}
                onChange={(e) => setForm({ ...form, takeaway_price: e.target.value })} />
            </Field>
          </div>
          <p className="muted" style={{ margin: '-6px 2px 12px', fontSize: 13 }}>
            Charged on top of the price for takeaway/delivery (covers the box, bag, etc.).
            {form.price !== '' && (
              <> Takeaway sells for <strong>{money((Number(form.price) || 0) + (Number(form.takeaway_price) || 0), currency)}</strong>.</>
            )}
          </p>
          <label className="flex items-center gap" style={{ fontWeight: 600 }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={form.is_available}
              onChange={(e) => setForm({ ...form, is_available: e.target.checked })} />
            Available
          </label>
        </>
      ) : (
        <RecipeEditor ref={recipeRef} menuItemId={savedId} price={Number(form.price) || 0} currency={currency} />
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
 * it uses, in any unit (grams or pieces of a kg item).
 * Whatever is listed here is deducted from stock automatically each time the
 * menu item is ordered. New ingredients can be created inline. The cost shown
 * is a CLOSE REFERENCE from the ingredient's average purchase cost.
 */
const RecipeEditor = forwardRef(function RecipeEditor({ menuItemId, price, currency }, ref) {
  const lines = useFetch(`/recipes?menu_item_id=${menuItemId}`, [menuItemId]);
  const stock = useFetch('/stock-items?limit=300&is_active=true', []);

  // Ingredients created inline during this session, shown immediately.
  const [extraStock, setExtraStock] = useState([]);

  const allStock = useMemo(() => {
    const seen = new Set();
    return [...(stock.data || []), ...extraStock].filter((s) => !seen.has(s.id) && seen.add(s.id));
  }, [stock.data, extraStock]);
  const stockMap = useMemo(() => Object.fromEntries(allStock.map((s) => [s.id, s])), [allStock]);
  // Ingredients & drinks can go in a recipe; packaging is handled separately.
  const ingredientChoices = useMemo(() => allStock.filter((s) => s.kind !== 'packaging'), [allStock]);

  const [draft, setDraft] = useState({ stock_item_id: '', newName: '', qty: '', unit_code: 'g' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const pkgRef = useRef(null);

  // Any unit can be used. When it is of another kind than the stock unit (pcs of
  // a kg item), the item's piece weight links the two; `measureText` is what the
  // user typed for it on the draft row (undefined = untouched).
  const [measureText, setMeasureText] = useState(undefined);
  const draftItem = stockMap[draft.stock_item_id];
  const draftMeasure = draftItem ? measureBetween(draft.unit_code, draftItem.unit_code) : null;
  const measureReady = !draftMeasure || Number(measureText ?? shownMeasure(draftItem, draftMeasure)) > 0;

  function estLineCost(line) {
    const si = stockMap[line.stock_item_id];
    const qty = si ? toStockQty(si, line.qty, line.unit_code) : null;
    return qty === null ? null : qty * Number(si.avg_unit_cost);
  }

  const totalCost = (lines.data || []).reduce((sum, l) => sum + (estLineCost(l) || 0), 0);
  const foodPct = price > 0 ? (totalCost / price) * 100 : null;

  function pickIngredient(val) {
    setMeasureText(undefined);
    if (val === '__new__') {
      setDraft({ ...draft, stock_item_id: '__new__', newName: '' });
      return;
    }
    const si = stockMap[val];
    setDraft({ ...draft, stock_item_id: val, newName: '', unit_code: si?.unit_code || draft.unit_code });
  }

  const isNewIngredient = draft.stock_item_id === '__new__';

  // One action: if the ingredient is new, create it in the store first, then
  // attach the recipe line. First-time users never see a separate "create" step.
  // Returns true when a line was saved, false otherwise (so callers like the
  // "Done" button know whether it is safe to close).
  async function addLine() {
    const name = draft.newName.trim();
    if (isNewIngredient && !name) return false;
    if (!draft.stock_item_id || draft.qty === '' || !draft.unit_code) return false;
    if (!measureReady) {
      setError(`Fill in “${draftMeasure.label}” so ${draftItem.name} can be converted.`);
      return false;
    }
    setError(null);
    setBusy(true);
    try {
      let stockItemId = draft.stock_item_id;

      if (isNewIngredient) {
        // If an ingredient with this name already exists, reuse it instead of
        // failing on the unique-name rule — first-time users often re-type a
        // name that is already in the store.
        const existing = allStock.find(
          (s) => s.name.trim().toLowerCase() === name.toLowerCase()
        );
        if (existing) {
          stockItemId = existing.id;
        } else {
          const created = await http.post('/stock-items', {
            name,
            unit_code: draft.unit_code,
            kind: 'ingredient',
          });
          setExtraStock((prev) => [...prev, created]);
          stockItemId = created.id;
          stock.reload();
        }
      }

      // Don't try to add the same ingredient twice (that would be rejected).
      if ((lines.data || []).some((l) => l.stock_item_id === stockItemId)) {
        setError('That ingredient is already in the recipe. Remove it first to change the amount.');
        return false;
      }

      if (draftMeasure && measureText !== undefined && measureText !== shownMeasure(draftItem, draftMeasure)) {
        await http.patch(`/stock-items/${stockItemId}`, {
          [draftMeasure.field]: storedMeasure(measureText, draftMeasure),
        });
        stock.reload();
      }

      await http.post('/recipes', {
        menu_item_id: menuItemId,
        stock_item_id: stockItemId,
        qty: Number(draft.qty),
        unit_code: draft.unit_code,
      });
      setDraft({ stock_item_id: '', newName: '', qty: '', unit_code: 'g' });
      setMeasureText(undefined);
      lines.reload();
      return true;
    } catch (e) {
      setError(e.friendlyMessage || 'Could not add the ingredient. Please try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  // Called when the user leaves the step (Done / Back). If they filled the
  // "add" row but never pressed "+ Add", save it now so their work isn't lost.
  const draftStarted =
    (isNewIngredient ? draft.newName.trim() !== '' : draft.stock_item_id !== '') ||
    draft.qty !== '';
  const draftComplete =
    (isNewIngredient ? draft.newName.trim() !== '' : draft.stock_item_id !== '') &&
    draft.qty !== '';

  useImperativeHandle(ref, () => ({
    async flush() {
      // Save a half-finished food ingredient row first.
      if (draftStarted) {
        if (!draftComplete) {
          setError('Finish this ingredient (pick/name it and type how much) or clear the boxes before leaving.');
          return 'incomplete';
        }
        if (!(await addLine())) return 'failed';
      }
      // Then let the packaging section save its own pending row.
      if (pkgRef.current) {
        const res = await pkgRef.current.flush();
        if (res === 'incomplete' || res === 'failed') return res;
      }
      return 'added';
    },
  }));

  async function removeLine(id) {
    setError(null);
    try {
      await http.del(`/recipes/${id}`);
      lines.reload();
    } catch (e) {
      setError(e.friendlyMessage);
    }
  }

  // Only the first load: a reload must not unmount the packaging section below,
  // which may hold a half-filled row.
  if (stock.loading && !stock.data) return <Spinner />;

  return (
    <>
      <Alert>{stock.error}</Alert>

      <div className="section-title">🍽 Food ingredients</div>
      <p className="muted" style={{ margin: '0 0 10px', fontSize: 13 }}>
        What the dish is made of. Taken from your store every time it's ordered.
      </p>

      {lines.loading ? (
        <Spinner />
      ) : lines.data?.length ? (
        <>
          <div className="muted" style={{ fontWeight: 600, marginBottom: 8 }}>
            In this dish ({lines.data.length})
          </div>
          <div className="ing-list">
            {lines.data.map((l) => {
              const si = stockMap[l.stock_item_id];
              const c = estLineCost(l);
              return (
                <div key={l.id} className="ing-row">
                  <div className="ing-info">
                    <div className="ing-name">{si?.name || <span className="muted">Unknown ingredient</span>}</div>
                    <div className="ing-amt">
                      {num(l.qty)} {l.unit_code}
                      {c != null && <span className="muted"> · about {money(c, currency)}</span>}
                    </div>
                  </div>
                  <button className="btn sm" onClick={() => removeLine(l.id)}>Remove</button>
                </div>
              );
            })}
          </div>
          {totalCost > 0 && (
            <div className="ing-summary muted">
              Approx. recipe cost {money(totalCost, currency)}
              {foodPct != null && <> · <span style={pctStyle(foodPct)}>{num(foodPct, 1)}% of price</span></>}
            </div>
          )}
        </>
      ) : (
        <Empty>No ingredients yet — add the first one below.</Empty>
      )}

      {/* Add-ingredient panel — one simple form for every line */}
      <div className="card" style={{ marginTop: 14, background: 'var(--bg-subtle, #fafafa)' }}>
        <strong style={{ display: 'block', marginBottom: 2 }}>Add an ingredient</strong>
        <p className="muted" style={{ margin: '0 0 12px', fontSize: 13 }}>
          Pick an ingredient (or add a new one) and type how much one serving uses.
        </p>

        {error && <div className="alert error" style={{ marginBottom: 12 }}>{error}</div>}

        <div className="inline" style={{ alignItems: 'flex-end' }}>
          <Field label="Ingredient">
            {isNewIngredient ? (
              <input
                autoFocus
                placeholder="e.g. Onion"
                value={draft.newName}
                onChange={(e) => setDraft({ ...draft, newName: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && addLine()}
              />
            ) : (
              <select value={draft.stock_item_id} onChange={(e) => pickIngredient(e.target.value)}>
                <option value="">Select…</option>
                {ingredientChoices.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
                <option value="__new__">➕ New ingredient…</option>
              </select>
            )}
          </Field>
          <Field label="How much">
            <input type="number" min="0" step="0.0001" style={{ width: 90 }} value={draft.qty}
              onChange={(e) => setDraft({ ...draft, qty: e.target.value })} />
          </Field>
          <Field label="Unit">
            <select value={draft.unit_code} onChange={(e) => { setMeasureText(undefined); setDraft({ ...draft, unit_code: e.target.value }); }}>
              {UNIT_CODES.map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
          </Field>
          <button
            className="btn primary"
            disabled={busy || !draft.stock_item_id || (isNewIngredient && !draft.newName.trim()) || draft.qty === ''}
            onClick={addLine}
          >
            {busy ? 'Adding…' : '+ Add'}
          </button>
        </div>

        {draftMeasure && (
          <MeasureInput item={draftItem} measure={draftMeasure} value={measureText} onChange={setMeasureText} />
        )}

        {isNewIngredient && (
          <button
            type="button"
            className="link-btn"
            onClick={() => setDraft({ ...draft, stock_item_id: '', newName: '' })}
          >
            ← Pick from existing ingredients
          </button>
        )}

        <p className="muted" style={{ margin: '12px 2px 0', fontSize: 12 }}>
          New ingredients are saved to your store automatically. Each time this dish is ordered,
          these amounts are taken out of stock. Costs shown are an estimate from recent purchase prices.
        </p>
      </div>

      <div className="recipe-divider" />

      <PackagingEditor ref={pkgRef} menuItemId={menuItemId} currency={currency} />
    </>
  );
});

/**
 * Takeaway packaging / tools for one menu item — kept SEPARATE from the food
 * ingredients above. These are the boxes, bags, cups, etc. used only when the
 * dish is taken away or delivered (and when a dine-in order packs leftovers).
 * They are drawn from the store (stock items of kind "packaging") when the
 * order is packed, and show up as the order's packaging cost.
 */
const PackagingEditor = forwardRef(function PackagingEditor({ menuItemId, currency }, ref) {
  const rules = useFetch(
    `/packaging-rules/item?menu_item_id=${menuItemId}&order_type=takeaway`,
    [menuItemId]
  );
  const stock = useFetch('/stock-items?limit=300&is_active=true', []);
  const [extra, setExtra] = useState([]);
  const [draft, setDraft] = useState({ stock_item_id: '', newName: '', qty: '1' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const allPackaging = useMemo(() => {
    const seen = new Set();
    return [...(stock.data || []).filter((s) => s.kind === 'packaging'), ...extra].filter(
      (s) => !seen.has(s.id) && seen.add(s.id)
    );
  }, [stock.data, extra]);
  const stockMap = useMemo(() => Object.fromEntries(allPackaging.map((s) => [s.id, s])), [allPackaging]);

  const isNew = draft.stock_item_id === '__new__';

  function pick(val) {
    setDraft({ ...draft, stock_item_id: val, newName: '' });
  }

  // Returns true on success (so the "Done" flush knows whether it is safe).
  async function addRule() {
    const name = draft.newName.trim();
    if (isNew && !name) return false;
    if (!draft.stock_item_id || draft.qty === '' || Number(draft.qty) <= 0) return false;
    setError(null);
    setBusy(true);
    try {
      let stockItemId = draft.stock_item_id;
      if (isNew) {
        const existing = allPackaging.find((s) => s.name.trim().toLowerCase() === name.toLowerCase());
        if (existing) {
          stockItemId = existing.id;
        } else {
          const created = await http.post('/stock-items', {
            name,
            unit_code: 'pcs',
            kind: 'packaging',
          });
          setExtra((prev) => [...prev, created]);
          stockItemId = created.id;
          stock.reload();
        }
      }
      if ((rules.data || []).some((r) => r.stock_item_id === stockItemId)) {
        setError('That tool is already listed. Remove it first to change the quantity.');
        return false;
      }
      await http.post('/packaging-rules/item', {
        menu_item_id: menuItemId,
        order_type: 'takeaway',
        stock_item_id: stockItemId,
        qty: Number(draft.qty),
      });
      setDraft({ stock_item_id: '', newName: '', qty: '1' });
      rules.reload();
      return true;
    } catch (e) {
      setError(e.friendlyMessage || 'Could not add the packaging tool. Please try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function removeRule(id) {
    setError(null);
    try {
      await http.del(`/packaging-rules/item/${id}`);
      rules.reload();
    } catch (e) {
      setError(e.friendlyMessage);
    }
  }

  const draftStarted = isNew ? draft.newName.trim() !== '' : draft.stock_item_id !== '';
  const draftComplete = draftStarted && draft.qty !== '' && Number(draft.qty) > 0;

  useImperativeHandle(ref, () => ({
    async flush() {
      if (!draftStarted) return 'empty';
      if (!draftComplete) {
        setError('Finish this tool (pick/name it and set how many) or clear the boxes before leaving.');
        return 'incomplete';
      }
      return (await addRule()) ? 'added' : 'failed';
    },
  }));

  return (
    <>
      <div className="section-title">🥡 Takeaway packaging / tools</div>
      <p className="muted" style={{ margin: '0 0 10px', fontSize: 13 }}>
        Boxes, bags or cups used only for takeaway &amp; delivery (and dine-in leftovers).
        Taken from your store when the order is packed.
      </p>

      {rules.loading || stock.loading ? (
        <Spinner />
      ) : rules.data?.length ? (
        <div className="ing-list">
          {rules.data.map((r) => {
            const si = stockMap[r.stock_item_id];
            const cost = si ? Number(si.avg_unit_cost) * Number(r.qty) : null;
            return (
              <div key={r.id} className="ing-row">
                <div className="ing-info">
                  <div className="ing-name">{si?.name || <span className="muted">Unknown tool</span>}</div>
                  <div className="ing-amt">
                    × {num(r.qty)}
                    {cost != null && cost > 0 && <span className="muted"> · about {money(cost, currency)}</span>}
                  </div>
                </div>
                <button className="btn sm" onClick={() => removeRule(r.id)}>Remove</button>
              </div>
            );
          })}
        </div>
      ) : (
        <Empty>No takeaway tools yet — this dish will still use any order-wide packaging (e.g. carry bag).</Empty>
      )}

      <div className="card" style={{ marginTop: 14, background: 'var(--bg-subtle, #fafafa)' }}>
        <strong style={{ display: 'block', marginBottom: 2 }}>Add a takeaway tool</strong>
        <p className="muted" style={{ margin: '0 0 12px', fontSize: 13 }}>
          Pick a packaging item (or add a new one) and how many each takeaway serving needs.
        </p>

        {error && <div className="alert error" style={{ marginBottom: 12 }}>{error}</div>}

        <div className="inline" style={{ alignItems: 'flex-end' }}>
          <Field label="Packaging tool">
            {isNew ? (
              <input
                autoFocus
                placeholder="e.g. Juice cup"
                value={draft.newName}
                onChange={(e) => setDraft({ ...draft, newName: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && addRule()}
              />
            ) : (
              <select value={draft.stock_item_id} onChange={(e) => pick(e.target.value)}>
                <option value="">Select…</option>
                {allPackaging.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
                <option value="__new__">➕ New packaging tool…</option>
              </select>
            )}
          </Field>
          <Field label="How many">
            <input type="number" min="1" step="1" style={{ width: 90 }} value={draft.qty}
              onChange={(e) => setDraft({ ...draft, qty: e.target.value })} />
          </Field>
          <button
            className="btn primary"
            disabled={busy || !draft.stock_item_id || (isNew && !draft.newName.trim()) || draft.qty === ''}
            onClick={addRule}
          >
            {busy ? 'Adding…' : '+ Add'}
          </button>
        </div>

        {isNew && (
          <button
            type="button"
            className="link-btn"
            onClick={() => setDraft({ ...draft, stock_item_id: '', newName: '' })}
          >
            ← Pick from existing tools
          </button>
        )}
      </div>
    </>
  );
});
