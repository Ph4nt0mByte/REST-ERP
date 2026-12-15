import { shownMeasure } from '../lib/units';

/**
 * "1 pc ≈ [180] g" — the one number that links the unit the user picked to the
 * unit the item is stocked in. Starts from what the item already has (its own
 * value or the general estimate) and asks for it when nothing is known.
 * `value` is what the user typed so far; undefined means untouched.
 */
export default function MeasureInput({ item, measure, value, onChange }) {
  const saved = shownMeasure(item, measure);
  const shown = value ?? saved;
  let note = 'your own value';
  if (shown === '') note = 'needed once, to convert this item';
  else if (shown !== saved) note = 'will be saved for this item';
  // Only these two have general estimates; ml_per_piece is always the user's.
  else if (item[`${measure.field}_custom`] === false) note = 'general estimate, change it if you weighed yours';

  return (
    <div className="measure">
      <span>{measure.one} ≈</span>
      <input
        type="number"
        min="0"
        step="any"
        aria-label={measure.label}
        className={shown === '' ? 'needed' : ''}
        value={shown}
        onChange={(e) => onChange(e.target.value)}
      />
      <span>{measure.unit}</span>
      <span className="muted">{note}</span>
    </div>
  );
}
