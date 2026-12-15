import { useEffect, useRef, useState } from 'react';
import { FaceFrame, guideText, readGuide, type FaceGuide } from './face-guide.js';
import { setVoiceMuted, signal, speak, voiceMuted } from './feedback.js';

// Por defecto toma las fotos por sí sola, guiando con flechas, texto y voz. Con `auto={false}` hay botón manual.
export function FaceCapture({ onComplete, onCancel, auto = true }: {
  onComplete: (frames: [string, string, string]) => void; onCancel: () => void; auto?: boolean;
}) {
  const preview = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | undefined>(undefined);
  const frames = useRef<string[]>([]);
  const [step, setStep] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [guide, setGuide] = useState<FaceGuide>();
  const [aligned, setAligned] = useState(false);
  const [flash, setFlash] = useState(false);
  const [done, setDone] = useState(false);
  const [muted, setMuted] = useState(voiceMuted);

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
    setFlash(true);
    window.setTimeout(() => setFlash(false), 220);
    const [first, second, third] = frames.current;
    if (first && (!auto || (second && third))) {
      // Aviso de que la captura salió bien antes de enviarla: marco verde, sonido, vibración y voz.
      signal('face-ok');
      speak('Listo, rostro leído');
      setReady(false);
      setDone(true);
      stream.current?.getTracks().forEach((track) => track.stop());
      frames.current = [];
      const photos: [string, string, string] = [first, second ?? first, third ?? first];
      window.setTimeout(() => onComplete(photos), 700);
    } else {
      signal('frame');
      setStep(frames.current.length);
    }
  }

  // Guía con flechas hasta que el rostro queda centrado. Nunca bloquea: tras varios intentos, sigue.
  useEffect(() => {
    if (!auto || !ready || aligned) return;
    const controller = new AbortController();
    let timer = 0;
    let tries = 0;
    async function look() {
      const next = preview.current ? await readGuide(preview.current, controller.signal) : undefined;
      if (controller.signal.aborted) return;
      setGuide(next);
      if (next) speak(guideText(next));
      if (!next || next === 'OK' || ++tries >= 20) setAligned(true);
      else timer = window.setTimeout(() => void look(), 600);
    }
    timer = window.setTimeout(() => void look(), 800);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [auto, ready, aligned]);

  useEffect(() => {
    if (!auto || !ready || !aligned) return;
    const timer = window.setTimeout(capture, step ? 1_000 : 500);
    return () => window.clearTimeout(timer);
  }, [auto, ready, aligned, step]);

  return <section className="stack face-capture" aria-label="Captura facial">
    <div className="camera-guide" role="status">
      {auto && <span>Foto {step + 1} de 3</span>}
      <strong>{done ? 'Rostro leído ✓' : auto ? 'Mira de frente y no te muevas' : 'Mira de frente a la cámara'}</strong>
    </div>
    <FaceFrame guide={done ? 'OK' : guide} done={done} flash={flash}><video ref={preview} muted playsInline className="face-preview" aria-label="Vista previa de la cámara" /></FaceFrame>
    {!ready && !error && !done && <p role="status">Abriendo cámara…</p>}
    {error && <p className="error feedback" role="alert">{error}</p>}
    <div className="toolbar">
      {!auto && <button type="button" className="btn primary" disabled={!ready} onClick={capture}>Capturar foto</button>}
      <button type="button" className="btn" onClick={() => { setVoiceMuted(!muted); setMuted(!muted); }}>{muted ? 'Activar voz' : 'Silenciar voz'}</button>
      <button type="button" className="btn" onClick={onCancel}>Cancelar captura</button>
    </div>
  </section>;
}
