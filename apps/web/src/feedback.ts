/** Avisos al usuario al checar: sonido corto, vibración y voz. Todo es opcional y nunca falla si el equipo no lo soporta. */
export type Cue = 'frame' | 'face-ok' | 'punch-ok' | 'punch-review' | 'error';

const tones: Record<Cue, number[]> = {
  frame: [880],
  'face-ok': [660, 990],
  'punch-ok': [660, 880, 1175],
  'punch-review': [520, 520],
  error: [330, 220],
};
const buzz: Record<Cue, number | number[]> = {
  frame: 25,
  'face-ok': [40, 40, 40],
  'punch-ok': [90, 50, 90],
  'punch-review': [160, 80, 160],
  error: [320],
};

let audio: AudioContext | undefined;

export function tonesFor(cue: Cue): readonly number[] { return tones[cue]; }
export function buzzFor(cue: Cue): number | readonly number[] { return buzz[cue]; }

export function signal(cue: Cue) {
  try { navigator.vibrate?.(buzz[cue] as number | number[]); } catch { /* iPhone no vibra desde el navegador */ }
  try {
    audio ??= new AudioContext();
    void audio.resume();
    const ctx = audio;
    tones[cue].forEach((frequency, index) => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + index * 0.14;
      oscillator.frequency.value = frequency;
      oscillator.type = 'sine';
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.13);
    });
  } catch { /* sin audio disponible */ }
}

let lastSpoken = '';
let lastSpokenAt = 0;
let muted: boolean | undefined;
export function voiceMuted() {
  muted ??= typeof localStorage !== 'undefined' && localStorage.getItem('relochecador.voz') === 'off';
  return muted;
}
export function setVoiceMuted(value: boolean) {
  muted = value;
  localStorage.setItem('relochecador.voz', value ? 'off' : 'on');
  if (value) window.speechSynthesis?.cancel();
}

/** Dice la instrucción en voz alta (español). No repite la misma frase en menos de 3 s. */
export function speak(text: string) {
  if (voiceMuted() || !('speechSynthesis' in window)) return;
  const now = Date.now();
  if (text === lastSpoken && now - lastSpokenAt < 3_000) return;
  lastSpoken = text;
  lastSpokenAt = now;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'es-MX';
    utterance.rate = 1.05;
    window.speechSynthesis.speak(utterance);
  } catch { /* sin voz disponible */ }
}

const spokenType: Record<string, string> = {
  IN: 'Entrada registrada', OUT: 'Salida registrada', BREAK_OUT: 'Inicio de comida registrado',
  BREAK_IN: 'Regreso de comida registrado', VISIT_IN: 'Inicio de visita registrado', VISIT_OUT: 'Fin de visita registrado',
};

/** Lo que se dice en voz alta al terminar una checada: el tipo (entrada, salida…) y el nombre de pila. */
export function punchAnnouncement(punch: { type: string; status: string; employeeName?: string | undefined }) {
  if (punch.status === 'REJECTED') return 'Checada rechazada';
  if (punch.status !== 'OK') return 'Checada enviada a revisión';
  const first = punch.employeeName?.trim().split(/\s+/)[0];
  return `${spokenType[punch.type] ?? 'Checada registrada'}${first ? `, ${first}` : ''}`;
}
