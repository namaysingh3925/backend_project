import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, tokens } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  // Restore the session on page load, and react to forced sign-outs from the API client.
  useEffect(() => {
    const onForcedLogout = () => setUser(null);
    window.addEventListener('auth:logout', onForcedLogout);

    (async () => {
      if (tokens.access || tokens.refresh) {
        try {
          const { data } = await api.get('/auth/me');
          setUser(data.data);
        } catch {
          tokens.clear();
        }
      }
      setReady(true);
    })();

    return () => window.removeEventListener('auth:logout', onForcedLogout);
  }, []);

  const login = useCallback(async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    tokens.save(data.data);
    setUser(data.data.user);
  }, []);

  const register = useCallback(async (body) => {
    const { data } = await api.post('/auth/register', body);
    tokens.save(data.data);
    setUser(data.data.user);
  }, []);

  const logout = useCallback(async () => {
    const refresh = tokens.refresh;
    tokens.clear();
    setUser(null);
    if (refresh) api.post('/auth/logout', { refresh_token: refresh }).catch(() => {});
  }, []);

  const value = useMemo(() => ({ user, ready, login, register, logout }), [user, ready, login, register, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
