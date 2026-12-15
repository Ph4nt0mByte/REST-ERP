// Unit conversion for previews. The database does the real conversion
// (to_stock_qty in migration 0005); keep the two in step.

// factor = how many of the kind's small unit (g, ml, pcs) one unit is.
const UNITS = {
  kg: { kind: 'weight', factor: 1000 },
  g: { kind: 'weight', factor: 1 },
  l: { kind: 'volume', factor: 1000 },
  ml: { kind: 'volume', factor: 1 },
  pcs: { kind: 'count', factor: 1 },
};

export const UNIT_CODES = Object.keys(UNITS);

// What links two kinds of unit for one stock item: 1 `from` = N `to`.
// `scale` is for display: density is stored per ml but asked per litre.
const MEASURES = [
  { field: 'grams_per_piece', from: 'count', to: 'weight', one: '1 pc', unit: 'g', scale: 1, label: '1 piece weighs (g)' },
  { field: 'ml_per_piece', from: 'count', to: 'volume', one: '1 pc', unit: 'ml', scale: 1, label: '1 piece holds (ml)' },
  { field: 'grams_per_ml', from: 'volume', to: 'weight', one: '1 litre', unit: 'g', scale: 1000, label: '1 litre weighs (g)' },
];

/** The measure needed to convert between two units, or null if none is. */
export function measureBetween(a, b) {
  const kinds = [UNITS[a]?.kind, UNITS[b]?.kind];
  if (kinds[0] === kinds[1]) return null;
  return MEASURES.find((m) => kinds.includes(m.from) && kinds.includes(m.to)) || null;
}

/** The measures that can matter for an item stocked in `unit`. */
export function measuresForUnit(unit) {
  const kind = UNITS[unit]?.kind;
  return MEASURES.filter((m) => m.from === kind || m.to === kind);
}

/** An item's measure as shown to the user ('' when it is not known). */
export function shownMeasure(item, measure) {
  const v = Number(item?.[measure.field]);
  return v > 0 ? String(Number((v * measure.scale).toFixed(4))) : '';
}

/** The reverse: what the user typed, as stored (null when left empty). */
export function storedMeasure(text, measure) {
  return text === '' ? null : Number(text) / measure.scale;
}

/** `qty` of an item in its stock unit, or null when it can't be converted yet. */
export function toStockQty(item, qty, unit) {
  const f = UNITS[unit];
  const t = UNITS[item?.unit_code];
  if (!f || !t) return null;
  let small = Number(qty) * f.factor;
  const m = measureBetween(unit, item.unit_code);
  if (m) {
    const v = Number(item[m.field]);
    if (!(v > 0)) return null;
    small = f.kind === m.from ? small * v : small / v;
  }
  return small / t.factor;
}

/** The same stock expressed the other way round, e.g. 5 kg of bananas in pcs. */
export function otherWay(item) {
  if (!(Number(item.grams_per_piece) > 0) || !(Number(item.current_qty) > 0)) return null;
  const kind = UNITS[item.unit_code]?.kind;
  if (kind === 'weight') {
    const g = Number(item.current_qty) * UNITS[item.unit_code].factor;
    return { qty: g / Number(item.grams_per_piece), unit: 'pcs' };
  }
  if (kind === 'count') {
    return { qty: (Number(item.current_qty) * Number(item.grams_per_piece)) / 1000, unit: 'kg' };
  }
  return null;
}
