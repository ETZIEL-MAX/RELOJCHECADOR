/**
 * Datos de arranque: 1 empresa, 1 sucursal, 1 horario L-V 9:00-18:00, reglas de nómina v1,
 * 3 empleados y usuarios (admin, RH y empleada 0001 para probar checada 1:1 desde celular).
 * Idempotente: se puede correr varias veces.
 */
import { config as loadEnv } from 'dotenv';
import { createPrisma } from '../src/db.js';
import { defaultDatabaseUrl } from '../src/sqlite-file.js';
import { hashPassword } from '../src/modules/auth/password.js';

loadEnv({ path: '../../.env', quiet: true });

const url = process.env.DATABASE_URL ?? defaultDatabaseUrl;
const demo = process.env.SEED_DEMO === 'true';
const companyName = process.env.SEED_COMPANY_NAME?.trim() || (demo ? 'Empresa Demo' : 'Mi empresa');
const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@demo.mx').trim().toLowerCase();
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? '';
if (!adminPassword || adminPassword.length < 12) throw new Error('Define SEED_ADMIN_PASSWORD (mínimo 12 caracteres)');

const prisma = createPrisma(url);

async function main() {
  const company = await prisma.company.upsert({
    where: { instanceSlot: 1 },
    update: {},
    create: {
      name: companyName,
      ...(demo && { rfc: 'DEM010101AAA' }),
      timezone: 'America/Mexico_City',
      settings: { create: { defaultPayFrequency: 'WEEKLY', payrollOutputMode: 'INTERNAL', state: 'CDMX' } },
    },
  });

  await prisma.payrollRuleSet.upsert({
    where: { companyId_version: { companyId: company.id, version: 1 } },
    update: {},
    create: {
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

  const passwordHash = await hashPassword(adminPassword);
  await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: { email: adminEmail, name: 'Administrador', role: 'ADMIN', companyId: company.id, passwordHash },
  });
  if (!demo) {
    console.log(`Empresa ${company.name} lista. Administrador ${adminEmail}.`);
    return;
  }

  const branch = await prisma.branch.upsert({
    where: { companyId_name: { companyId: company.id, name: 'Matriz' } },
    update: {},
    create: {
      companyId: company.id,
      name: 'Matriz',
      lat: 19.432608,
      lng: -99.133209,
      radiusMeters: 100,
      maxAccuracyMeters: 100,
    },
  });

  const schedule = await prisma.schedule.upsert({
    where: { companyId_name: { companyId: company.id, name: 'Oficina L-V 9-18' } },
    update: {},
    create: {
      companyId: company.id,
      name: 'Oficina L-V 9-18',
      days: {
        create: [0, 1, 2, 3, 4, 5, 6].map((weekday) =>
          weekday === 0 || weekday === 6
            ? { weekday, isRestDay: true }
            : { weekday, inTime: '09:00', outTime: '18:00', breakMin: 60 },
        ),
      },
    },
  });

  const employees = [
    { number: '0001', name: 'Ana López', dailySalary: 450 },
    { number: '0002', name: 'Luis Pérez', dailySalary: 380 },
    { number: '0003', name: 'María García', dailySalary: 520 },
  ];
  let firstEmployeeId: string | null = null;
  for (const e of employees) {
    const saved = await prisma.employee.upsert({
      where: { companyId_number: { companyId: company.id, number: e.number } },
      update: {},
      create: { ...e, companyId: company.id, branchId: branch.id, scheduleId: schedule.id },
    });
    if (e.number === '0001') firstEmployeeId = saved.id;
  }

  await prisma.user.upsert({
    where: { email: 'rh@demo.mx' },
    update: {},
    create: { email: 'rh@demo.mx', name: 'Recursos Humanos', role: 'HR', companyId: company.id, passwordHash },
  });
  if (firstEmployeeId) {
    await prisma.user.upsert({
      where: { email: 'ana@demo.mx' },
      update: { employeeId: firstEmployeeId },
      create: {
        email: 'ana@demo.mx',
        name: 'Ana López',
        role: 'EMPLOYEE',
        companyId: company.id,
        employeeId: firstEmployeeId,
        passwordHash,
      },
    });
  }

  console.log(
    `Seed listo: empresa ${company.name}, sucursal ${branch.name}, ${employees.length} empleados, admin ${adminEmail}`,
  );
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
