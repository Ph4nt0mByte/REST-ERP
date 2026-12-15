import { useEffect } from 'react';

export function Spinner({ label = 'Loading…' }) {
  return <div className="spinner">{label}</div>;
}

export function Empty({ children = 'Nothing here yet.' }) {
  return <div className="empty">{children}</div>;
}

export function Alert({ kind = 'error', children }) {
  if (!children) return null;
  return <div className={`alert ${kind}`}>{children}</div>;
}

export function Badge({ status }) {
  const known = ['open', 'completed', 'cancelled'];
  const cls = known.includes(status) ? status : 'gray';
  return <span className={`badge ${cls}`}>{status}</span>;
}

export function Modal({ title, onClose, children, footer, size }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-overlay" onMouseDown={onClose}>
      <div className={`modal${size ? ` ${size}` : ''}`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex between items-center">
          <h3>{title}</h3>
          <button className="btn sm" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        {children}
        {footer && <div className="btn-row mt modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

/** A labelled field wrapper. */
export function Field({ label, children }) {
  return (
    <div className="field">
      {label && <label>{label}</label>}
      {children}
    </div>
  );
}
