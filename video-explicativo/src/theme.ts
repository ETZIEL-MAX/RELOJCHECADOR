import { interpolate, spring } from 'remotion';

export const FPS = 30;
export const SCENE_FRAMES = 240; // 8 segundos por paso
export const TOTAL_SCENES = 7;
export const TOTAL_FRAMES = SCENE_FRAMES * TOTAL_SCENES; // 1680 frames = 56 s

export const palette = {
  stageBg: '#0b1913',
  stageBgAlt: '#122920',
  creamCard: '#fffef8',
  creamSoft: '#f3f4ec',
  line: '#c8d0c3',
  darkLine: '#234737',
  ink: '#132c21',
  muted: '#45594e',
  emerald: '#176041',
  emeraldBright: '#26a96c',
  emeraldNeon: '#4ce09b',
  emeraldWash: '#e4f1dc',
  amber: '#d98a1c',
  amberWash: '#f9edcf',
  danger: '#b63b30',
  dangerWash: '#fbe5e0',
  cyan: '#38bdf8',
  white: '#ffffff',
};

export const STEP_TITLES = [
  '1 · Base SQLite',
  '2 · Geocerca',
  '3 · Biometría',
  '4 · Celular / Ruta',
  '5 · Tablet 1:N',
  '6 · Revisión RH',
  '7 · Prenómina',
] as const;

export function popIn(frame: number, delay: number, fps = FPS) {
  return spring({
    frame: Math.max(0, frame - delay),
    fps,
    config: { damping: 14, stiffness: 150, mass: 0.8 },
  });
}

export function fadeSlide(frame: number, delay: number, distance = 28) {
  const progress = interpolate(frame, [delay, delay + 18], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  return {
    opacity: progress,
    transform: `translateY(${(1 - progress) * distance}px)`,
  };
}
