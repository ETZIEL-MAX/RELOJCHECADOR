import { readFileSync, rmSync } from 'node:fs';
import type { PrismaClient } from './db.js';
import { hashPassword } from './modules/auth/password.js';

export interface FirstCompany {
  name: string;
  email: string;
  password: string;
}

/** Deja un equipo recién instalado con su empresa y su administrador. No toca una base que ya tiene empresa. */
export async function ensureCompany(db: PrismaClient, input: FirstCompany): Promise<void> {
  if (await db.company.count()) return;
  if (input.password.length < 12) throw new Error('La contraseña del administrador necesita al menos 12 caracteres');
  const passwordHash = await hashPassword(input.password);
  await db.$transaction(async (tx) => {
    const company = await tx.company.create({
      data: {
        name: input.name.trim(),
        timezone: 'America/Mexico_City',
        settings: { create: { defaultPayFrequency: 'WEEKLY', payrollOutputMode: 'INTERNAL', state: 'CDMX' } },
      },
    });
    await tx.payrollRuleSet.create({
      data: {
        companyId: company.id,
        version: 1,
        toleranceMin: 10,
        lateFromMin: 11,
        severeLateMin: 30,
        latesPerAbsence: 3,
        absenceDeductsSeventhDay: true,
        missingPunchIsAbsence: false,
        earlyLeaveMode: 'PROPORTIONAL',
        overtimeDoubleHours: 9,
        holidayMultiplier: 3,
      },
    });
    await tx.user.create({
      data: {
        email: input.email.trim().toLowerCase(),
        name: 'Administrador',
        role: 'ADMIN',
        companyId: company.id,
        passwordHash,
      },
    });
  });
}

/**
 * Cuenta de RH que la persona escribió al registrar la tablet. Se lee una sola vez y el archivo
 * (que trae la contraseña en claro) se borra al instante. Un archivo ilegible se ignora.
 */
export function takePendingAdmin(file: string): { email: string; password: string } | null {
  let raw: string;
  try { raw = readFileSync(file, 'utf8'); } catch { return null; }
  rmSync(file, { force: true });
  try {
    const { email, password } = JSON.parse(raw) as { email?: unknown; password?: unknown };
    return typeof email === 'string' && typeof password === 'string' ? { email, password } : null;
  } catch { return null; }
}

/** Correo del administrador de la empresa (null si todavía no hay empresa). */
export async function adminEmail(db: PrismaClient): Promise<string | null> {
  const admin = await db.user.findFirst({ where: { role: 'ADMIN' }, orderBy: { createdAt: 'asc' }, select: { email: true } });
  return admin?.email ?? null;
}
