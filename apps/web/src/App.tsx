import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useSearchParams } from 'react-router';
import { hasRole, type LoginResponse, type MfaChallenge, type PublicUser, type Role } from '@relochecador/shared';
import { useAuth } from './auth.js';
import { Checador } from './Checador.js';
import { FaceStation } from './FaceStation.js';
import { TestStation } from './TestStation.js';
import { Panel } from './Panel.js';
import { PasswordPage } from './PasswordPage.js';
const testStation = import.meta.env.DEV && import.meta.env.VITE_STATION_DEMO === '1';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<Login />} />
      <Route path="/contrasena" element={<PasswordPage />} />
      <Route path="/checador" element={<Checador />} />
      <Route path="/checar" element={testStation ? <TestStation /> : <FaceStation />} />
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
    <main className="center entry-page">
      <section className="card stack entry-card">
        <h1>RELOchecador</h1>
        <nav className="stack" aria-label="Elige qué quieres hacer">
          <Link className="btn primary" to="/checar">{testStation ? 'Simular una checada' : 'Checar con cámara'}</Link>
          <Link className="btn" to="/checador">Abrir mi cuenta de empleado</Link>
          <Link className="btn" to="/panel">Abrir el panel de RH</Link>
        </nav>
      </section>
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
  const { login, completeMfa } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [challenge, setChallenge] = useState<MfaChallenge>();
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState<LoginResponse>();

  function continueTo(user: PublicUser) {
    const destination = user.role === 'EMPLOYEE' || params.get('destino') === 'checador' ? '/checador' : '/panel';
    navigate(user.passwordChangeRequired ? '/contrasena' : destination, { replace: true });
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = challenge ? await completeMfa(challenge.ticket, code) : await login(email, password);
      setPassword('');
      setCode('');
      if ('ticket' in result) setChallenge(result);
      else if (result.recoveryCodes) {
        setChallenge(undefined);
        setRecovery(result);
      } else continueTo(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión');
    } finally {
      setBusy(false);
    }
  }

  if (recovery) return <main className="center entry-page">
    <section className="card stack entry-card">
      <h1>Códigos de recuperación</h1>
      <p>Guárdalos en un lugar seguro. Cada código permite un acceso cuando no tengas tu app autenticadora.</p>
      <ul className="recovery-codes">{recovery.recoveryCodes?.map((item) => <li key={item}><code>{item}</code></li>)}</ul>
      <button className="btn primary" onClick={() => continueTo(recovery.user)}>Ya guardé mis códigos</button>
    </section>
  </main>;

  if (challenge) return <main className="center entry-page">
    <form className="card stack entry-card" onSubmit={onSubmit}>
      <h1>{challenge.setup ? 'Configura la verificación en dos pasos' : 'Verificación en dos pasos'}</h1>
      {challenge.setup && <>
        <p>Escanea el QR con tu app autenticadora.</p>
        <img src={challenge.setup.qr} width={216} height={216} alt="Código QR para la app autenticadora" />
        <details><summary>Introducir la clave manualmente</summary><code className="mfa-key">{challenge.setup.secret}</code></details>
      </>}
      <label>{challenge.setup ? 'Código de la app' : 'Código de la app o de recuperación'}
        <input autoComplete="one-time-code" autoCapitalize="characters" inputMode={challenge.setup ? 'numeric' : 'text'}
          maxLength={23} required value={code} onChange={(event) => setCode(event.target.value)} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn primary" disabled={busy}>{busy ? 'Verificando…' : 'Verificar código'}</button>
      <button type="button" className="btn" disabled={busy} onClick={() => {
        setChallenge(undefined); setCode(''); setError(null);
      }}>Volver al inicio de sesión</button>
    </form>
  </main>;

  return (
    <main className="center entry-page">
      <form className="card stack entry-card" onSubmit={onSubmit}>
        <Link className="wordmark" to="/">RELOchecador</Link>
        <h1>Iniciar sesión</h1>
        <p className="muted">Usa el correo y la contraseña que te dio tu empresa.</p>
        <label>
          Correo
          <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </label>
        <div className="stack password-field">
          <label>Contraseña
          <input
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          </label>
          <button type="button" className="text-button" aria-pressed={showPassword}
            onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? 'Ocultar clave' : 'Mostrar clave'}</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar'}
        </button>
        <Link to="/">Volver al inicio</Link>
      </form>
    </main>
  );
}
