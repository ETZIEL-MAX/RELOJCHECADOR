import { useState } from 'react';
import { Link } from 'react-router';
import type { EmployeeDto, FaceEnrollment } from '@relochecador/shared';
import { api } from './api.js';
import { FaceCapture } from './FaceCapture.js';
import { Feedback, useAction, useRows } from './PanelUi.js';

const poses = ['Mira de frente a la cámara.', 'Gira la cabeza hacia tu izquierda.', 'Gira la cabeza hacia tu derecha.'] as const;
const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];

async function preparePortrait(file: File) {
  if (!file.size || !imageTypes.includes(file.type)) throw new Error('Elige una imagen JPG, PNG o WebP.');
  if (file.size > 12 * 1024 * 1024) throw new Error('Elige una foto que pese menos de 12 MB.');
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('No se pudo abrir la imagen. Elige otra foto.');
  });
  try {
    const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx || canvas.width < 96 || canvas.height < 96) throw new Error('Elige una foto más grande y con el rostro visible.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [.82, .62, .48]) {
      const photo = canvas.toDataURL('image/jpeg', quality).split(',')[1];
      if (photo && photo.length <= 240_000) return photo;
    }
    throw new Error('No se pudo preparar la foto. Elige otra imagen.');
  } finally {
    bitmap.close();
  }
}

export function FaceEnrollmentForm({ token, employee, close }: { token: string; employee: EmployeeDto; close: () => void }) {
  const data = useRows((signal) => api.faceEnrollment(token, employee.id, signal));
  const action = useAction();
  const [noticeVersion, setNoticeVersion] = useState('');
  const [capturing, setCapturing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [revoking, setRevoking] = useState(false);

  async function save(input: FaceEnrollment) {
    data.setValue(await api.enrollFace(token, employee.id, input));
    action.setMessage('Rostro registrado.');
  }

  function enroll(photos: [string, string, string]) {
    setCapturing(false);
    void action.run(() => save({ photo: photos[0], consentConfirmed: true, noticeVersion }));
  }

  return <section className="stack inline-form" aria-label="Registro facial">
    <h3>Registro facial de {employee.name}</h3>
    <Feedback error={action.error || data.error} message={action.message} />
    {data.value === undefined && !data.error && <p role="status">Consultando registro facial…</p>}
    {data.value === null && <p>Sin registro facial.</p>}
    {data.value && <p>Registro activo desde {new Date(data.value.enrolledAt).toLocaleDateString('es-MX')}. Aviso {data.value.noticeVersion}.</p>}
    {capturing ? <FaceCapture poses={poses} single onComplete={enroll} onCancel={() => setCapturing(false)} /> :
      data.value !== undefined && employee.active && !revoking && <form className="stack" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const version = String(fields.get('noticeVersion')).trim();
        setNoticeVersion(version);
        if (!uploading) {
          setCapturing(true);
          return;
        }
        void action.run(async () => {
          const file = fields.get('photo');
          if (!(file instanceof File)) throw new Error('Selecciona la foto del empleado.');
          await save({ photo: await preparePortrait(file), consentConfirmed: true, noticeVersion: version });
          setUploading(false);
        });
      }}>
        <p><Link to="/privacidad" target="_blank" rel="noreferrer">Leer información de privacidad</Link>. Solicita a la empresa el aviso completo y escribe abajo su versión.</p>
        <label>Versión del aviso de privacidad<input name="noticeVersion" defaultValue={noticeVersion} required maxLength={80} /></label>
        <label className="check-label"><input type="checkbox" required />Confirmo que el empleado aceptó el aviso y autorizó el registro biométrico.</label>
        {uploading && <label>Foto del empleado
          <input name="photo" type="file" accept={imageTypes.join(',')} required disabled={action.pending} />
          <small className="muted">Elige una foto de frente, con buena luz y donde aparezca solo el empleado.</small>
        </label>}
        <div className="toolbar">
          <button className="btn primary" disabled={action.pending}>{uploading ? 'Guardar foto' : 'Iniciar captura facial'}</button>
          <button type="button" className="btn" disabled={action.pending} onClick={() => setUploading(!uploading)}>
            {uploading ? 'Usar cámara' : 'Subir una foto'}
          </button>
        </div>
      </form>}
    {revoking && <p role="status">Al eliminar el registro se borran la plantilla y la foto de referencia del empleado.</p>}
    {!capturing && <div className="toolbar">
      {data.value && (revoking
        ? <button className="btn danger" disabled={action.pending} onClick={() => void action.run(async () => {
          await api.revokeFace(token, employee.id);
          data.setValue(null);
          setRevoking(false);
          action.setMessage('Registro facial eliminado.');
        })}>Confirmar eliminación</button>
        : <button className="btn" disabled={action.pending} onClick={() => setRevoking(true)}>Eliminar registro facial</button>)}
      {revoking && <button className="btn" disabled={action.pending} onClick={() => setRevoking(false)}>Cancelar eliminación</button>}
      <button className="btn" disabled={action.pending} onClick={close}>Cerrar registro facial</button>
    </div>}
  </section>;
}
