import { useEffect, useState } from 'react';
import { TOAST_EVENT, type ToastDetail } from './api.js';

interface Toast extends ToastDetail { id: number }

/** Avisos flotantes: confirman que algo se guardó o dicen por qué falló, sin que quien usa el panel tenga que adivinarlo. */
export function Toasts() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    let next = 0;
    const timers = new Set<number>();
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<ToastDetail>).detail;
      const id = ++next;
      setItems((current) => [...current.slice(-2), { ...detail, id }]);
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        setItems((current) => current.filter((item) => item.id !== id));
      }, detail.kind === 'ok' ? 4_000 : 9_000);
      timers.add(timer);
    };
    window.addEventListener(TOAST_EVENT, onToast);
    return () => {
      window.removeEventListener(TOAST_EVENT, onToast);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);
  if (items.length === 0) return null;
  return <div className="toasts" aria-live="polite">
    {items.map((item) => <div key={item.id} className={`toast toast-${item.kind}`} role={item.kind === 'error' ? 'alert' : 'status'}>
      <span className="toast-mark" aria-hidden="true">{item.kind === 'ok' ? '✓' : '✕'}</span>
      <span>{item.text}</span>
      <button type="button" className="toast-close" aria-label="Cerrar aviso"
        onClick={() => setItems((current) => current.filter(({ id }) => id !== item.id))}>×</button>
    </div>)}
  </div>;
}
