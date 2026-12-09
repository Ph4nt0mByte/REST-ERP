import { useCallback, useEffect, useState } from 'react';
import { http } from '../lib/api';

/**
 * Fetch `url` and expose { data, loading, error, reload }.
 * Re-runs whenever any value in `deps` changes.
 */
export function useFetch(url, deps = []) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const reload = useCallback(() => {
    let active = true;
    setLoading(true);
    setError(null);
    http
      .get(url)
      .then((d) => active && setData(d))
      .catch((e) => active && setError(e.friendlyMessage || 'Failed to load'))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => reload(), [reload]);

  return { data, loading, error, reload, setData };
}
