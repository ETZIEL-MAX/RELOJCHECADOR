import type { ReactNode } from 'react';

// Flechas tal como se ven en la vista previa en espejo.
const guides = {
  OK: { arrow: '✓', side: 'center', text: 'Perfecto, no te muevas' },
  NONE: { arrow: '', side: 'center', text: 'Pon tu rostro dentro del óvalo' },
  CLOSER: { arrow: '⤢', side: 'center', text: 'Acércate' },
  BACK: { arrow: '⤡', side: 'center', text: 'Aléjate un poco' },
  LEFT: { arrow: '←', side: 'left', text: 'Muévete a la izquierda' },
  RIGHT: { arrow: '→', side: 'right', text: 'Muévete a la derecha' },
  UP: { arrow: '↑', side: 'top', text: 'Sube un poco el rostro' },
  DOWN: { arrow: '↓', side: 'bottom', text: 'Baja un poco el rostro' },
  TURN_LEFT: { arrow: '↶', side: 'left', text: 'Voltea a la izquierda, mira de frente' },
  TURN_RIGHT: { arrow: '↷', side: 'right', text: 'Voltea a la derecha, mira de frente' },
} as const;
export type FaceGuide = keyof typeof guides;
export const guideText = (guide: FaceGuide) => guides[guide].text;

/** Pregunta al servidor hacia dónde mover el rostro. Devuelve undefined si no hay respuesta. */
export async function readGuide(video: HTMLVideoElement, signal: AbortSignal): Promise<FaceGuide | undefined> {
  if (!video.videoWidth || !video.videoHeight) return undefined;
  const scale = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  const photo = canvas.toDataURL('image/jpeg', .7).split(',')[1];
  try {
    const response = await fetch('/api/v1/punches/face-guide', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ photo }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
    });
    if (!response.ok) return undefined;
    const { guide } = await response.json() as { guide: string };
    return guide in guides ? guide as FaceGuide : undefined;
  } catch {
    return undefined;
  }
}

/** Vista de cámara con el óvalo donde va el rostro y la flecha de hacia dónde moverse. */
export function FaceFrame({ guide, children, done = false, flash = false }: { guide: FaceGuide | undefined; children: ReactNode; done?: boolean; flash?: boolean }) {
  const current = guides[guide ?? 'NONE'];
  return <div className={`face-frame${guide === 'OK' ? ' aligned' : ''}${done ? ' done' : ''}${flash ? ' flash' : ''}`}>
    {children}
    <span className="face-oval" aria-hidden="true" />
    {current.arrow && <span className={`face-arrow ${current.side}`} aria-hidden="true">{current.arrow}</span>}
    {done && <span className="face-done" aria-hidden="true">✓</span>}
    <strong className="face-hint" aria-live="polite">{done ? 'Listo, rostro leído' : current.text}</strong>
  </div>;
}
