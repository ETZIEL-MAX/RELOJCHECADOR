import type { FastifyInstance } from 'fastify';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
/** Rutas que sirven para conectar a OTROS equipos (teléfonos de empleados, tablets remotas). */
const OTHER_DEVICES = /^\/api\/v1\/(access-keys|access\/redeem|employees\/[^/?]+\/mobile-account)(?:[/?]|$)/;

/**
 * Modo independiente: la tablet es el único equipo. Solo contesta a su propia conexión (127.0.0.1) y
 * rechaza lo que sirve para dar acceso a otros teléfonos o tablets. Se aplica directo a la instancia raíz
 * (sin encapsular) para cubrir todas las rutas que se registren después.
 */
export function standaloneGuard(app: FastifyInstance) {
  app.addHook('onRequest', async (req, reply) => {
    // Se usa la dirección real del socket: un encabezado X-Forwarded-For no puede aparentar ser la tablet.
    if (!LOOPBACK.has(req.socket.remoteAddress ?? '')) {
      return reply.code(403).send({ message: 'Modo independiente: este servidor solo se usa desde la propia tablet.' });
    }
    if (OTHER_DEVICES.test(req.url)) {
      return reply.code(403).send({ message: 'Modo independiente: esta tablet no se conecta con otros dispositivos.' });
    }
  });
}
