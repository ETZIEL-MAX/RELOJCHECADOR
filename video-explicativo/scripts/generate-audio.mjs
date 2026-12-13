import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

function makeWav(durationSec, generator, sampleRate = 44100) {
  const samples = Math.floor(durationSec * sampleRate);
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // Mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples; i++) {
    const t = i / sampleRate;
    const val = Math.max(-1, Math.min(1, generator(t)));
    buffer.writeInt16LE(Math.round(val * 32767), 44 + i * 2);
  }
  return buffer;
}

const outDir = resolve(import.meta.dirname, '../public/sfx');
mkdirSync(outDir, { recursive: true });

// Suave campanilla de transición de escena (acorde armónico corto)
const stepChime = makeWav(0.38, (t) => {
  const env = Math.exp(-t * 10) * Math.min(1, t * 120);
  return env * (0.55 * Math.sin(2 * Math.PI * 523.25 * t) + 0.45 * Math.sin(2 * Math.PI * 659.25 * t));
});
writeFileSync(resolve(outDir, 'step-chime.wav'), stepChime);

// Doble tono ascendente de checada aprobada
const confirmPop = makeWav(0.45, (t) => {
  const f = t < 0.14 ? 587.33 : 880;
  const localT = t < 0.14 ? t : t - 0.14;
  const env = Math.exp(-localT * 11) * Math.min(1, localT * 140);
  return env * 0.7 * Math.sin(2 * Math.PI * f * t);
});
writeFileSync(resolve(outDir, 'confirm-pop.wav'), confirmPop);
console.log('Archivos SFX generados en public/sfx');
