import { useState, type FormEvent, type ReactNode } from 'react';
import { Toasts } from './Toasts.js';
import { lockedScreen } from './native-access.js';
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router';
import { hasRole, type LoginResponse, type MfaChallenge, type PublicUser, type Role } from '@relochecador/shared';
import { useAuth } from './auth.js';
import { HoursPage } from './Horas.js';
import { RequestsPage } from './Solicitudes.js';
import { EntrarPage } from './Entrar.js';
import { Checador } from './Checador.js';
import { FaceStation } from './FaceStation.js';
import { Panel } from './Panel.js';
import { PasswordPage } from './PasswordPage.js';

/** Flecha para regresar a la pantalla anterior; solo aparece si hay una a la que volver. */
function BackArrow() {
  const navigate = useNavigate();
  useLocation(); // vuelve a evaluarse en cada cambio de pantalla
  const index = (window.history.state as { idx?: number } | null)?.idx ?? 0;
  if (index < 1) return null;
  return <div className="back-bar"><button type="button" className="btn back-button" onClick={() => navigate(-1)}>← Atrás</button></div>;
}

/** En un equipo que entró con clave de RH no se ve nada más que el checador: ni nómina, ni panel, ni horas. */
function Open({ children }: { children: ReactNode }) {
  const locked = lockedScreen();
  return locked ? <Navigate to={locked} replace /> : <>{children}</>;
}

export function App() {
  return (
    <>
    <Toasts />
    <BackArrow />
    <Routes>
      <Route path="/" element={<Open><Home /></Open>} />
      <Route path="/login" element={<Open><Login /></Open>} />
      <Route path="/contrasena" element={<Open><PasswordPage /></Open>} />
      <Route path="/checador" element={<Checador />} />
      <Route path="/checar" element={<FaceStation />} />
      <Route path="/entrar" element={<EntrarPage />} />
      <Route path="/horas" element={<Open><HoursPage /></Open>} />
      <Route path="/solicitudes" element={<Open><RequestsPage /></Open>} />
      <Route path="/privacidad" element={<PrivacyPage />} />
      <Route
        path="/panel"
        element={
          <Open><RequireRole roles={['HR', 'SUPERVISOR']}>
            <Panel />
          </RequireRole></Open>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}

function Home() {
  return (
    <main className="center entry-page">
      <section className="card stack entry-card">
        <h1>RELOchecador</h1>
        <p className="muted">Reloj checador con cámara y ubicación. Elige qué necesitas hacer:</p>
        <nav className="stack home-choices" aria-label="Elige qué quieres hacer">
          <div className="stack"><Link className="btn primary" to="/checar">Checar con cámara</Link>
            <p className="muted">Para empleados: registra tu entrada, tu comida o tu salida con tu cara.</p></div>
          <div className="stack"><Link className="btn" to="/panel">Abrir el panel de RH</Link>
            <p className="muted">Solo para RH y supervisores: asistencia, empleados, enlaces para checar y nómina. Pide tu correo y contraseña.</p></div>
          <div className="stack"><Link className="btn" to="/solicitudes">Mis solicitudes</Link>
            <p className="muted">Para empleados: corregir una checada que olvidaste (hasta 15 días) o registrar vacaciones, incapacidad o una falta justificada.</p></div>
          <Link to="/privacidad">Información de privacidad</Link>
        </nav>
      </section>
    </main>
  );
}

function PrivacyPage() {
  return <main className="page"><article className="card stack">
    <h1>Cómo se guardan tus datos</h1>
    <p>Esta página explica el funcionamiento del sistema y no sustituye al aviso de privacidad completo de la empresa.</p>
    <h2>Datos biométricos</h2>
    <p>Al registrar tu rostro, el sistema crea una plantilla numérica para compararla con la cámara cuando checas. La plantilla y una foto de referencia se guardan cifradas en la base de datos. Las nuevas imágenes de checadas en revisión se conservan cifradas solo en la memoria del servidor: desaparecen al reiniciar o al revisar la checada, y tienen un límite de tiempo y espacio. Las imágenes de revisión guardadas antes de este cambio siguen sujetas a su eliminación programada.</p>
    <Link to="/">Volver al inicio</Link>
  </article></main>;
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
    const destination = user.role === 'EMPLOYEE' && params.get('destino') === 'horas' ? '/horas'
      : user.role === 'EMPLOYEE' && params.get('destino') === 'solicitudes' ? '/solicitudes'
      : user.role === 'EMPLOYEE' || params.get('destino') === 'checador' ? '/checador' : '/panel';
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
