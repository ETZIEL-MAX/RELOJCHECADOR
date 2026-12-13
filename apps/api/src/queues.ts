/** Nombres de colas BullMQ compartidos por la API y el worker. */
export const QUEUES = {
  /** Eventos de dominio despachados desde el outbox. */
  domainEvents: 'domain-events',
  /** Tareas programadas (barrido del outbox, incidencias diarias, etc.). */
  maintenance: 'maintenance',
} as const;

/** Convierte REDIS_URL en opciones de conexión para BullMQ. */
export function redisConnection(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    username: u.username || undefined,
    password: u.password ? decodeURIComponent(u.password) : undefined,
    db: u.pathname.length > 1 ? Number(u.pathname.slice(1)) : 0,
    maxRetriesPerRequest: null,
  };
}
