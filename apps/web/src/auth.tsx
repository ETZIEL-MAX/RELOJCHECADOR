import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { LoginOutcome, LoginResponse, PublicUser } from '@relochecador/shared';
import { api, ApiError, browserSession, temporaryPunchError } from './api.js';
import { recoverNativeAccess } from './native-access.js';
import { clearPunchSync } from './offline-punches.js';

interface AuthState {
  user: PublicUser | null;
  token: string | null;
  loading: boolean;
  logoutError: string;
  signingOut: boolean;
  login: (email: string, password: string) => Promise<LoginOutcome>;
  completeMfa: (ticket: string, code: string) => Promise<LoginResponse>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<PublicUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);
const cacheKey = 'relochecador.employee-profile';
function rememberEmployee(user: PublicUser) {
  if (user.role === 'EMPLOYEE' && !user.passwordChangeRequired) localStorage.setItem(cacheKey, JSON.stringify(user));
  else localStorage.removeItem(cacheKey);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(browserSession);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [logoutError, setLogoutError] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    sessionStorage.removeItem('relochecador.token');
    if (!token) return;
    let cancelled = false;
    const signal = AbortSignal.timeout(6_000);
    api
      .me(token, signal)
      // La app Android recuerda la clave que dio RH: si la sesión venció, entra sola.
      .catch(async (error: unknown) => {
        if (!(error instanceof ApiError && error.status === 401) || !(await recoverNativeAccess('EMPLOYEE'))) throw error;
        return api.me(token, signal);
      })
      .then((u) => {
        if (cancelled) return;
        setUser(u);
        rememberEmployee(u);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (temporaryPunchError(error)) {
          try {
            const cached = JSON.parse(localStorage.getItem(cacheKey) ?? 'null') as PublicUser | null;
            if (cached?.role === 'EMPLOYEE' && !cached.passwordChangeRequired) {
              setUser(cached);
              return;
            }
          } catch { /* sesión local ilegible */ }
        } else localStorage.removeItem(cacheKey);
        setToken(null);
        setUser(null);
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [token]);

  const storeSession = useCallback((res: LoginResponse) => {
    rememberEmployee(res.user);
    setUser(res.user);
    setToken(browserSession);
    setLoading(false);
    return res.user;
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const result = await api.login(email, password);
    if ('user' in result) storeSession(result);
    return result;
  }, [storeSession]);

  const completeMfa = useCallback(async (ticket: string, code: string) => {
    const result = await api.completeMfa(ticket, code);
    storeSession(result);
    return result;
  }, [storeSession]);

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
    setToken(null);
    localStorage.removeItem(cacheKey);
    void clearPunchSync('employee').catch(() => undefined);
    setUser(null);
    setLoading(false);
  }, [signingOut, token]);

  const value = useMemo(() => ({ user, token, loading, login, completeMfa, changePassword, logout, logoutError, signingOut }),
    [user, token, loading, login, completeMfa, changePassword, logout, logoutError, signingOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth fuera de AuthProvider');
  return ctx;
}
