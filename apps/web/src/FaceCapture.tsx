import { useEffect, useRef, useState } from 'react';

export function FaceCapture({ poses, onComplete, onCancel, fullscreen = false, single = false }: {
  poses: readonly [string, string, string]; onComplete: (frames: [string, string, string]) => void; onCancel: () => void;
  fullscreen?: boolean; single?: boolean;
}) {
  const preview = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | undefined>(undefined);
  const frames = useRef<string[]>([]);
  const [step, setStep] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function open() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        if (active) setError('La cámara requiere HTTPS y un navegador compatible.');
        return;
      }
      try {
        const camera = await navigator.mediaDevices.getUserMedia({
          audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        });
        if (!active || !preview.current) {
          camera.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.current = camera;
        preview.current.srcObject = camera;
        await preview.current.play();
        if (active) setReady(true);
      } catch {
        if (active) setError('No se pudo abrir la cámara. Revisa el permiso y vuelve a intentar.');
      }
    }
    void open();
    return () => {
      active = false;
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = undefined;
      frames.current = [];
    };
  }, []);

  function capture() {
    const video = preview.current;
    if (!ready || !video?.videoWidth || !video.videoHeight) return;
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) {
      setError('No se pudo tomar la foto. Vuelve a iniciar la captura.');
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    let jpeg = canvas.toDataURL('image/jpeg', .82).split(',')[1];
    if (jpeg && jpeg.length > 240_000) jpeg = canvas.toDataURL('image/jpeg', .62).split(',')[1];
    if (jpeg && jpeg.length > 240_000) jpeg = canvas.toDataURL('image/jpeg', .48).split(',')[1];
    if (!jpeg || jpeg.length < 24 || jpeg.length > 240_000) {
      setError('No se pudo tomar una foto utilizable. Vuelve a intentar.');
      return;
    }
    setError('');
    frames.current.push(jpeg);
    const [first, second, third] = frames.current;
    if (first && (single || (second && third))) {
      setReady(false);
      stream.current?.getTracks().forEach((track) => track.stop());
      frames.current = [];
      onComplete([first, second ?? first, third ?? first]);
    } else {
      setStep(frames.current.length);
    }
  }

  return <section className={fullscreen ? 'face-capture camera-fullscreen' : 'stack face-capture'} aria-label="Captura facial">
    <div className="camera-guide" role="status">
      {!single && <span>Foto {step + 1} de {poses.length}</span>}
      <strong>{single ? 'Mira de frente a la cámara' : poses[step]}</strong>
    </div>
    <video ref={preview} muted playsInline className="face-preview" aria-label="Vista previa de la cámara" />
    {!ready && !error && <p role="status">Abriendo cámara…</p>}
    {error && <p className="error feedback" role="alert">{error}</p>}
    <div className={fullscreen ? 'camera-actions' : 'toolbar'}>
      <button type="button" className="btn primary" disabled={!ready} onClick={capture}>Capturar foto</button>
      <button type="button" className="btn" onClick={onCancel}>Cancelar captura</button>
    </div>
  </section>;
}
