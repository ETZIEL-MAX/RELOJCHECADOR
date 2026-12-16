import { z } from 'zod';
import { defaultDatabaseUrl, sqlitePath } from './sqlite-file.js';

const ConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().default(defaultDatabaseUrl).refine((url) => {
    try { sqlitePath(url); return true; } catch { return false; }
  }, 'Usa una ruta de archivo SQLite con el prefijo file:'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET debe tener al menos 32 caracteres'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  BIOMETRIC_KEY: z.base64url().length(43).optional(),
  MFA_REQUIRED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  MFA_KEY: z.base64url().length(43).optional(),
  /** Nombre de esta empresa en el directorio del VPS. */
  DIRECTORY_COMPANY: z.string().default('local'),
  /** Dirección pública de esta empresa (https://<empresa>.reloj.bitcomes.com): la que llevan los enlaces para empleados. */
  PUBLIC_URL: z.preprocess((value) => value === '' ? undefined : value, z.url().optional()),
  DIRECTORY_URL: z.url().optional(),
  DIRECTORY_FINGERPRINT: z.string().regex(/^[0-9a-fA-F]{64}$/).optional(),
  DIRECTORY_TOKEN: z.string().min(16).optional(),
  /** Modo independiente: solo la propia tablet usa el servidor; no hay VPN, directorio ni enlaces para otros equipos. */
  STANDALONE: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  ALLOW_SAME_HOST_ORIGIN: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  CORS_ORIGIN: z
    .string()
    .default('http://localhost:5173')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
}).refine((config) => config.NODE_ENV !== 'production' || Boolean(config.BIOMETRIC_KEY),
  { path: ['BIOMETRIC_KEY'], message: 'Configura una clave facial de 32 bytes en producción' });

export type AppConfig = z.infer<typeof ConfigSchema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = ConfigSchema.safeParse(env);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuración inválida → ${detail}`);
  }
  return parsed.data;
}
