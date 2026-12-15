// Arma en build/server solo lo que el servidor necesita para correr dentro de Android.
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const build = join(here, 'build');
const staging = join(build, 'deploy');
const out = join(build, 'server');
const run = (command) => execSync(command, { cwd: root, stdio: 'inherit' });

rmSync(staging, { recursive: true, force: true });
rmSync(out, { recursive: true, force: true });
run('pnpm build');
// hoisted: sin enlaces simbólicos, que no sobreviven dentro de un APK.
run(`pnpm --config.node-linker=hoisted --filter @relochecador/api deploy --legacy --prod "${staging}"`);

// Lista de lo que entra (no de lo que sale): así nunca viajan data/, .env ni pruebas.
mkdirSync(out, { recursive: true });
for (const [from, to] of [
  ['dist', 'dist'],
  ['package.json', 'package.json'],
]) cpSync(join(staging, from), join(out, to), { recursive: true, dereference: true });
cpSync(join(root, 'apps/api/prisma/migrations'), join(out, 'prisma/migrations'), { recursive: true });
// Las pantallas web (panel y checar) las entrega el propio servidor de la tablet.
cpSync(join(root, 'apps/web/dist'), join(out, 'web'), { recursive: true });
for (const file of ['register-sqlite-shim.mjs', 'better-sqlite-shim.mjs']) cpSync(join(here, file), join(out, file));

// Solo dependencias de ejecución: sin pares (herramienta de Prisma, TypeScript). El reconocimiento facial local
// (Human + su motor WASM) sí viaja: la tablet servidor reconoce el rostro de cada checada.
const skip = /^@tensorflow\/(?!tfjs-(core|converter|backend-wasm|backend-cpu)$)/;
const manifest = (directory) => JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
const locate = (from, name) => {
  for (let directory = from; directory.startsWith(staging); directory = dirname(directory)) {
    const candidate = join(directory, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return candidate;
  }
  return null;
};
const seen = new Set();
const queue = [staging];
for (const name of ['@vladmandic/human', '@tensorflow/tfjs-core', '@tensorflow/tfjs-converter', '@tensorflow/tfjs-backend-wasm', '@tensorflow/tfjs-backend-cpu']) {
  const found = locate(staging, name);
  if (!found) throw new Error(`Falta ${name} para el reconocimiento facial`);
  seen.add(found);
  queue.push(found);
}
while (queue.length) {
  const directory = queue.pop();
  const { dependencies = {}, optionalDependencies = {} } = manifest(directory);
  for (const name of Object.keys({ ...dependencies, ...optionalDependencies })) {
    const found = skip.test(name) ? null : locate(directory, name);
    if (!found) {
      if (!skip.test(name) && name in dependencies) throw new Error(`Falta la dependencia ${name} de ${directory}`);
      continue;
    }
    if (!seen.has(found)) {
      seen.add(found);
      queue.push(found);
    }
  }
}
for (const directory of seen) {
  // Las carpetas anidadas se copian por su propia entrada, solo si hacen falta.
  cpSync(directory, join(out, relative(staging, directory)), {
    recursive: true,
    dereference: true,
    filter: (source) => !relative(directory, source).split(/[\\/]/).includes('node_modules'),
  });
}
// Human trae variantes de navegador y muchos modelos que no se usan: solo queda lo que el analizador carga.
const humanDir = join(out, 'node_modules/@vladmandic/human');
for (const entry of readdirSync(join(humanDir, 'dist'))) if (!['human.node.js', 'human.node-wasm.js'].includes(entry)) rmSync(join(humanDir, 'dist', entry));
const keepModels = /^(blazeface|facemesh|faceres|antispoof|liveness)\.(json|bin)$/;
for (const entry of readdirSync(join(humanDir, 'models'))) if (!keepModels.test(entry)) rmSync(join(humanDir, 'models', entry), { recursive: true });
let bytes = 0;
let files = 0;
(function prune(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) prune(path);
    else if (/\.(node|map|test\.js|d\.ts|d\.mts|d\.cts)$/.test(entry.name)) rmSync(path);
    else {
      bytes += statSync(path).size;
      files += 1;
    }
  }
})(out);
rmSync(staging, { recursive: true, force: true });
console.log(`Servidor listo en ${out}: ${files} archivos, ${Math.round(bytes / 1048576)} MB`);
