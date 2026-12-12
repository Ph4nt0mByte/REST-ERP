import { Link } from 'react-router-dom';
import { useFetch } from '../hooks/useFetch';

// A warning strip listing stock items at or below their minimum level, so the
// user knows to purchase them. Shows nothing when everything is healthy.
export default function LowStockBanner() {
  const low = useFetch('/reports/low-stock', []);
  const items = low.data || [];
  if (low.loading || low.error || items.length === 0) return null;

  const names = items.slice(0, 6).map((i) => i.name).join(', ');
  const more = items.length > 6 ? ` +${items.length - 6} more` : '';

  return (
    <div className="lowstock-banner">
      <span className="ls-badge">⚠ Low stock</span>
      <span className="ls-text">
        {items.length} item{items.length === 1 ? '' : 's'} at or below minimum: <strong>{names}</strong>{more}.
      </span>
      <Link to="/purchases" className="btn sm">Purchase →</Link>
    </div>
  );
}
