import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, setOnUnauthorized } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [clinic, setClinic] = useState(null);
  const [status, setStatus] = useState('loading');

  const clearAuth = useCallback(() => {
    setUser(null);
    setClinic(null);
    setStatus('unauthenticated');
  }, []);

  const loadMe = useCallback(async () => {
    const data = await apiFetch('/auth/me');
    setUser(data.user);
    setClinic(data.clinic);
    setStatus('authenticated');
    return data;
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      clearAuth();
    });
    return () => setOnUnauthorized(null);
  }, [clearAuth]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await apiFetch('/auth/me');
        if (!active) return;
        setUser(data.user);
        setClinic(data.clinic);
        setStatus('authenticated');
      } catch {
        if (!active) return;
        clearAuth();
      }
    })();
    return () => {
      active = false;
    };
  }, [clearAuth]);

  const login = useCallback(
    async ({ email, password }) => {
      await apiFetch('/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      return loadMe();
    },
    [loadMe]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // Clear local auth state even if network/cookie call fails.
    } finally {
      clearAuth();
    }
  }, [clearAuth]);

  return (
    <AuthContext.Provider value={{ user, clinic, status, login, logout, refreshMe: loadMe }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
