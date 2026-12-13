import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useSearchParams } from 'react-router';
import { hasRole, type Role } from '@relochecador/shared';
import { useAuth } from './auth.js';
import { Checador } from './Checador.js';
import { Panel } from './Panel.js';
import { PasswordPage } from './PasswordPage.js';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<Login />} />
      <Route path="/contrasena" element={<PasswordPage />} />
      <Route path="/checador" element={<Checador />} />
      <Route
        path="/panel"
        element={
          <RequireRole roles={['HR', 'SUPERVISOR']}>
            <Panel />
          </RequireRole>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function Home() {
  return (
    <main className="center">
      <h1>RELOchecador</h1>
      <p className="muted">Asistencia, incidencias y prenómina</p>
      <nav className="stack">
        <Link className="btn primary" to="/checador">
          Checar
        </Link>
        <Link className="btn" to="/panel">
          Panel RH
        </Link>
      </nav>
    </main>
  );
}

function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <main className="center muted">Cargando…</main>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.passwordChangeRequired) return <Navigate to="/contrasena" replace />;
  if (!hasRole(user.role, roles)) return <main className="center">No tienes permiso para ver esta página.</main>;
  return <>{children}</>;
}

function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await login(email, password);
      const destination = user.role === 'EMPLOYEE' || params.get('destino') === 'checador' ? '/checador' : '/panel';
      navigate(user.passwordChangeRequired ? '/contrasena' : destination, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="center">
      <form className="card stack" onSubmit={onSubmit}>
        <h1>Iniciar sesión</h1>
        <label>
          Correo
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <label>
          Contraseña
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar'}
        </button>
        <Link to="/">Volver al inicio</Link>
      </form>
    </main>
  );
}
