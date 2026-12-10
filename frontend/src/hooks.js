import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage, fieldErrors } from './api.js';

/**
 * GET a path and track { data, meta, loading, error }. Pass null to skip.
 * `reload()` fetches again; previous data stays visible while reloading.
 */
export function useFetch(path) {
  const [state, setState] = useState({ data: null, meta: null, loading: Boolean(path), error: null });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) return undefined;
    let active = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    api
      .get(path)
      .then((res) => active && setState({ data: res.data.data, meta: res.data.meta ?? null, loading: false, error: null }))
      .catch((err) => active && setState({ data: null, meta: null, loading: false, error: errorMessage(err) }));
    return () => {
      active = false;
    };
  }, [path, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}

/**
 * Wrap a mutating action with busy/error state.
 *   const action = useAction();
 *   await action.run(() => api.post(...));   // returns true on success
 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [fields, setFields] = useState({});

  const run = useCallback(async (fn) => {
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await fn();
      return true;
    } catch (err) {
      setError(errorMessage(err));
      setFields(fieldErrors(err));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const reset = useCallback(() => {
    setError(null);
    setFields({});
  }, []);

  return { run, busy, error, fields, reset };
}
