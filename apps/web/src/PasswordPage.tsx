import { Navigate, useNavigate } from 'react-router';
import { useAuth } from './auth.js';
import { Feedback, useAction } from './PanelUi.js';

export function PasswordPage() {
  const { user, loading, changePassword, logout, logoutError, signingOut } = useAuth();
  const navigate = useNavigate();
  const action = useAction();
  if (loading) return <main className="center" role="status">Cargando sesión…</main>;
  if (!user) return <Navigate to="/login" replace />;

  return <main className="center station"><div className="station-wrap">
    <form className="card stack station-card" onSubmit={(event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      void action.run(async () => {
        const current = String(form.get('current'));
        const next = String(form.get('next'));
        if (next !== form.get('confirm')) throw new Error('Las contraseñas nuevas no coinciden.');
        if (next === current) throw new Error('Usa una contraseña distinta de la actual.');
        const updated = await changePassword(current, next);
        void navigate(updated.role === 'EMPLOYEE' ? '/checador' : '/panel', { replace: true });
      });
    }}>
      <h1>Cambiar contraseña</h1>
      {user.passwordChangeRequired && <p>Tu contraseña es temporal. Cámbiala para registrar checadas.</p>}
      <label>Contraseña actual<input name="current" type="password" autoComplete="current-password" required maxLength={200} /></label>
      <label>Nueva contraseña<input name="next" type="password" autoComplete="new-password" required minLength={12} maxLength={200} /></label>
      <label>Confirma la nueva contraseña<input name="confirm" type="password" autoComplete="new-password" required minLength={12} maxLength={200} /></label>
      <Feedback error={action.error} />
      <button className="btn primary" disabled={action.pending}>{action.pending ? 'Guardando…' : 'Guardar contraseña'}</button>
      <button className="text-button" type="button" disabled={action.pending || signingOut} onClick={logout}>Cerrar sesión</button>
      {logoutError && <p className="error feedback" role="alert">{logoutError}</p>}
    </form>
  </div></main>;
}
