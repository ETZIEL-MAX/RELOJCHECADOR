import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { LoginResponse, PublicUser } from '@relochecador/shared';
import { api, ApiError } from './api.js';

interface AuthState {
  user: PublicUser | null;
  token: string | null;
  loading: boolean;
  logoutError: string;
  signingOut: boolean;
  login: (email: string, password: string) => Promise<PublicUser>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<PublicUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);
// sessionStorage: el token se borra al cerrar la pestaña (más seguro en tablets compartidas).
const KEY = 'relochecador.token';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem(KEY));
  const [user, setUser] = useState<PublicUser | null>(null);
  const [loading, setLoading] = useState<boolean>(() => sessionStorage.getItem(KEY) !== null);
  const [logoutError, setLogoutError] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api
      .me(token)
      .then((u) => !cancelled && setUser(u))
      .catch(() => {
        if (cancelled) return;
        sessionStorage.removeItem(KEY);
        setToken(null);
        setUser(null);
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [token]);

  const storeSession = useCallback((res: LoginResponse) => {
    sessionStorage.setItem(KEY, res.accessToken);
    setUser(res.user);
    setToken(res.accessToken);
    setLoading(false);
    return res.user;
  }, []);

  const login = useCallback(async (email: string, password: string) =>
    storeSession(await api.login(email, password)), [storeSession]);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    if (!token) throw new Error('Inicia sesión para cambiar tu contraseña.');
    return storeSession(await api.changePassword(token, currentPassword, newPassword));
  }, [storeSession, token]);

  const logout = useCallback(async () => {
    if (signingOut) return;
    setSigningOut(true);
    setLogoutError('');
    try {
      if (token) await api.logout(token);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) {
        setLogoutError('No se pudo cerrar la sesión en el servidor. Comprueba la conexión e inténtalo de nuevo.');
        return;
      }
    } finally {
      setSigningOut(false);
    }
    sessionStorage.removeItem(KEY);
    setToken(null);
    setUser(null);
    setLoading(false);
  }, [signingOut, token]);

  const value = useMemo(() => ({ user, token, loading, login, changePassword, logout, logoutError, signingOut }),
    [user, token, loading, login, changePassword, logout, logoutError, signingOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth fuera de AuthProvider');
  return ctx;
}
