// SOLO PRUEBA: sustituye el módulo nativo de SQLite durante las pruebas locales.
import { registerHooks } from 'node:module';
const target = new URL('./better-sqlite-shim.mjs', import.meta.url).href;
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'better-sqlite3') return { url: target, shortCircuit: true };
  return nextResolve(specifier, context);
} });
