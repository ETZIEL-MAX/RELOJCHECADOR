import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import type { FastifyInstance } from 'fastify';

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.woff': 'font/woff', '.map': 'application/json', '.txt': 'text/plain; charset=utf-8',
};
const noCache = new Set(['/index.html', '/sw.js', '/registerSW.js']);
const security = {
  'Content-Security-Policy': ["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:", "media-src 'self' blob:", "connect-src 'self'", "worker-src 'self' blob:",
    "font-src 'self' data:", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'"].join('; '),
  'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=()',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function fileFor(root: string, pathname: string) {
  let decoded: string;
  try { decoded = decodeURIComponent(pathname); } catch { return null; }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const path = normalize(join(root, decoded));
  if (path !== root && !path.startsWith(root + sep)) return null;
  try { return statSync(path).isFile() ? path : null; } catch { return null; }
}

/** Entrega las pantallas web desde el propio servidor, igual que lo hace Caddy en la instalación normal. */
export function registerStaticWeb(app: FastifyInstance, directory: string) {
  const root = normalize(directory);
  app.setNotFoundHandler((req, reply) => {
    const pathname = req.url.split('?')[0] ?? '/';
    const isApi = /^\/(api|health|ready)(\/|$)/.test(pathname);
    if ((req.method !== 'GET' && req.method !== 'HEAD') || isApi) {
      return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: 'No encontrado' });
    }
    // Una ruta sin extensión es una pantalla de la app: se entrega el inicio y la app decide.
    let route = pathname === '/' || !extname(pathname) ? '/index.html' : pathname;
    let file = fileFor(root, route);
    if (!file && route !== '/index.html' && !extname(pathname)) { route = '/index.html'; file = fileFor(root, route); }
    if (!file) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: 'No encontrado' });
    reply.headers(security);
    reply.header('Content-Type', types[extname(file).toLowerCase()] ?? 'application/octet-stream');
    reply.header('Content-Length', statSync(file).size);
    reply.header('Cache-Control', noCache.has(route) ? 'no-cache' : route.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
    return reply.send(req.method === 'HEAD' ? '' : createReadStream(file));
  });
}
