import { useState } from 'react';
import type { IssuedAccessKey } from '@relochecador/shared';
import { accessLink } from './access-link.js';
import { api } from './api.js';
import { Feedback, useAction, useRows } from './PanelUi.js';

interface Props {
  token: string;
  target: { kind: 'EMPLOYEE'; employeeId: string } | { kind: 'BRANCH'; branchId: string };
  name: string;
  close: () => void;
}

/** Cuándo vence un enlace que nadie ha usado. */
export function expiryText(expiresAt: string | null): string {
  if (!expiresAt) return '';
  const date = new Date(expiresAt);
  return date.getTime() < Date.now()
    ? 'Ya venció: genera uno nuevo.'
    : `Vence el ${date.toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })} si nadie lo usa.`;
}

/** RH genera aquí la clave que liga un teléfono (empleado) o una tablet fija (sucursal) con la empresa. */
export function AccessKeyForm({ token, target, name, close }: Props) {
  const keys = useRows((signal) => api.accessKeys(token, signal));
  const info = useRows((signal) => api.accessInfo(token, signal));
  const action = useAction();
  const [issued, setIssued] = useState<IssuedAccessKey>();
  const [revoked, setRevoked] = useState(false);
  const [copied, setCopied] = useState(false);
  const [withPin, setWithPin] = useState(true);
  const current = keys.value?.find((key) => key.kind === target.kind &&
    (target.kind === 'EMPLOYEE' ? key.employeeId === target.employeeId : key.branchId === target.branchId));
  const employee = target.kind === 'EMPLOYEE';
  // El enlace lleva el dominio de la empresa, no la dirección numérica de la tablet.
  const origin = info.value?.publicUrl ?? window.location.origin;
  return <div className="inline-form stack">
    <h3>{employee ? `Clave del teléfono de ${name}` : `Clave de la tablet de ${name}`}</h3>
    <Feedback error={action.error || keys.error} />
    {keys.value === undefined && !keys.error && <p role="status">Cargando…</p>}
    {issued && <div className="stack feedback status-ok">
      <p>Entrega esta clave {employee ? 'al empleado' : 'a quien instala la tablet'} en privado. Solo se muestra ahora.</p>
      <label>Empresa<input value={info.value?.empresa ?? ''} readOnly onFocus={(event) => event.currentTarget.select()} /></label>
      <label>Clave<input className="access-key" value={issued.key} readOnly autoComplete="off" onFocus={(event) => event.currentTarget.select()} /></label>
      {employee && <label>Enlace de un solo uso (iPhone o cualquier navegador)<input value={accessLink(origin, issued.key)} readOnly autoComplete="off" onFocus={(event) => event.currentTarget.select()} /></label>}
      {employee && <div className="toolbar">
        <button className="btn" onClick={() => void navigator.clipboard?.writeText(accessLink(origin, issued.key)).then(() => setCopied(true), () => setCopied(false))}>{copied ? 'Enlace copiado' : 'Copiar enlace'}</button>
      </div>}
      {employee && issued.pin && <label>PIN de 6 dígitos (dáselo aparte, por llamada o en persona)<input className="access-key" value={issued.pin} readOnly autoComplete="off" inputMode="numeric" onFocus={(event) => event.currentTarget.select()} /></label>}
      {employee && <p className="muted">Sin instalar nada: el empleado abre el enlace en su teléfono, permite la cámara y la ubicación, y lo agrega a su pantalla de inicio. {expiryText(issued.expiresAt)} En cuanto un teléfono lo abre queda guardado ahí y el enlace ya no sirve en otro equipo.</p>}
      <p className="muted">{employee
        ? 'Se escribe una sola vez en la app Checador. Después el teléfono recuerda todo y no pide iniciar sesión.'
        : 'Se escribe una sola vez en la app Checador de la tablet. Después queda ligada a esta sucursal.'}</p>
    </div>}
    {revoked && <p className="feedback muted" role="status">Clave anulada. El equipo ya no puede entrar.</p>}
    {keys.value !== undefined && !issued && <div className="stack">
      {current && !revoked && <p>{current.linked
        ? `Ya está ligada a un equipo (${new Date(current.linkedAt ?? current.createdAt).toLocaleDateString('es-MX')}).`
        : `Hay un enlace sin usar. ${expiryText(current.expiresAt)}`}</p>}
      {!current && !revoked && <p>Aún no hay clave.</p>}
      {employee && <label className="check-label"><input type="checkbox" checked={withPin} onChange={(event) => setWithPin(event.target.checked)} /> Pedir un PIN de 6 dígitos al abrir el enlace (recomendado)</label>}
      <div className="toolbar">
        <button className="btn primary" disabled={action.pending} onClick={() => void action.run(async () => {
          setIssued(await api.issueAccessKey(token, employee ? { ...target, withPin } : target));
          setRevoked(false);
          keys.reload();
        })}>{action.pending ? 'Generando…' : current && !revoked ? 'Generar clave nueva' : 'Generar clave'}</button>
        {current && !revoked && <button className="btn" disabled={action.pending} onClick={() => void action.run(async () => {
          await api.revokeAccessKey(token, current.id);
          setRevoked(true);
          keys.reload();
        })}>Anular clave</button>}
      </div>
      {current && !revoked && <p className="muted">Generar una clave nueva anula la anterior y cierra la sesión del equipo que la usaba.</p>}
    </div>}
    <div><button className="btn" disabled={action.pending} onClick={close}>Cerrar</button></div>
  </div>;
}
