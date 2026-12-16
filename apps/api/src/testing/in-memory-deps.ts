import { randomUUID } from 'node:crypto';
import type {
  AccountingLayout,
  BankLayout,
  CompanySettingsDto,
  ExportTemplate,
  FiscalTable,
  PayFrequency,
  WorkMode,
} from '@relochecador/shared';
import { DEFAULT_PAYROLL_RULES } from '@relochecador/payroll-rules';
import type { DayScheduleInput } from '@relochecador/payroll-rules';
import type { AppDeps } from '../app.js';
import type { PrismaClient } from '../db.js';
import { Prisma } from '../generated/prisma/client.js';
import type { AuthUser } from '../modules/auth/user.repository.js';

export function createInMemoryPlatformDeps(passwordHash: string): {
  deps: Omit<AppDeps, 'config'>;
  outbox: Array<{ type: string; companyId: string }>;
} {
  const companyId = randomUUID();
  const branchId = randomUUID();
  const employeeId = randomUUID();
  const scheduleId = randomUUID();
  const branch = {
    id: branchId, companyId, name: 'Matriz', active: true, radiusMeters: 100, maxAccuracyMeters: 80,
    lat: new Prisma.Decimal(19.432608), lng: new Prisma.Decimal(-99.133209),
  };
  const branches = [branch];
  const employees: Array<{
    id: string; number: string; name: string; companyId: string; branchId: string; active: boolean;
    workMode: WorkMode; allowedBranchIds: string[];
    branch: typeof branch; scheduleId: string | null; dailySalary: Prisma.Decimal; payFrequency: PayFrequency | null;
    hiredAt: Date | null; departmentId: string | null;
  }> = [{
    id: employeeId, number: '0001', name: 'Ana', companyId, branchId, active: true, branch, scheduleId,
    workMode: 'FIXED_BRANCH', allowedBranchIds: [],
    dailySalary: new Prisma.Decimal(450), payFrequency: null, hiredAt: null, departmentId: null,
  }, {
    id: randomUUID(), number: '0002', name: 'Luis', companyId, branchId, active: true, branch, scheduleId,
    workMode: 'FIXED_BRANCH', allowedBranchIds: [],
    dailySalary: new Prisma.Decimal(430), payFrequency: null, hiredAt: null, departmentId: null,
  }];
  const hr = {
    id: randomUUID(), companyId, role: 'HR', active: true, name: 'RH', email: 'rh@demo.mx', passwordHash,
  } satisfies AuthUser;
  const ana = {
    id: randomUUID(), companyId, role: 'EMPLOYEE', active: true, name: 'Ana', email: 'ana@demo.mx', passwordHash,
    employeeId,
  } satisfies AuthUser & { employeeId: string };
  const other = { ...hr, id: randomUUID(), companyId: randomUUID(), email: 'otra@demo.mx' };
  type TestUser = AuthUser & { employeeId?: string };
  const users: TestUser[] = [hr, ana, other];
  const outbox: Array<{ type: string; companyId: string }> = [];
  const schedules: Array<{ id: string; companyId: string; name: string; days: DayScheduleInput[] }> = [{
    id: scheduleId, companyId, name: 'Oficina',
    days: [{ weekday: 1, inTime: '09:00', outTime: '18:00', breakMin: 60, isRestDay: false }],
  }];
  const holidays: Array<{ companyId: string; date: Date; name: string }> = [];
  const companyRecord = { id: companyId, name: 'Empresa demo', rfc: null as string | null, timezone: 'America/Mexico_City' };
  let settings: CompanySettingsDto | null = null;
  const exportTemplates: Array<ExportTemplate & { companyId: string }> = [];
  const bankLayouts = new Map<string, BankLayout>();
  const accountingLayouts = new Map<string, AccountingLayout>();
  type TestTaxTable = FiscalTable & { companyId: string; validFrom: Date; validTo: Date };
  const taxTables: TestTaxTable[] = [];
  type TemplateKey = { companyId_target: { companyId: string; target: ExportTemplate['target'] } };
  const rules = [{ ...DEFAULT_PAYROLL_RULES, id: randomUUID(), companyId, version: 1, validFrom: new Date() }];
  type TestIncident = {
    id: string; companyId: string; employeeId: string; date: Date; kind: string; minutes: number;
    justified: boolean; justificationNote: string | null; approvedBy: string | null; reviewedAt?: Date | null;
  };
  const incidents: TestIncident[] = [];
  const devices: Array<{
    id: string;
    tokenHash: string;
    companyId: string;
    locationMode: 'FIXED' | 'MOBILE';
    branchId: string | null;
    name: string;
    active: boolean;
    lastSeenAt: Date | null;
  }> = [];
  const clientSites: Array<{
    id: string;
    companyId: string;
    name: string;
    lat: Prisma.Decimal | null;
    lng: Prisma.Decimal | null;
    radiusMeters: number;
    active: boolean;
  }> = [];
  type DateFilter = { gte: Date; lte?: Date; lt?: Date };
  const within = (at: Date, range: DateFilter) =>
    at >= range.gte && (!range.lte || at <= range.lte) && (!range.lt || at < range.lt);
  type PunchWhere = {
    companyId: string; employeeId?: string; status?: { not?: string; in?: string[] };
    offlineCapturedAt?: null;
    at?: DateFilter;
    OR?: Array<{ at?: DateFilter; offlineCapturedAt: DateFilter | null }>;
  };
  type TestPunch = {
    companyId: string; employeeId: string; at: Date; status: string; lat: number; lng: number; reason: string | null;
    offlineId?: string | null; offlineCapturedAt?: Date | null; deviceId?: string | null;
    distanceM?: number | null; faceScore?: number | null; livenessScore?: number | null; reviewPhoto?: Uint8Array | null;
  };
  const punches: Array<Omit<TestPunch, 'lat' | 'lng'> & { id: string; lat: Prisma.Decimal | null; lng: Prisma.Decimal | null }> = [];
  type Lookup = { id?: string | { in: string[] }; companyId?: string; active?: boolean; number?: string; branchId?: string };
  type FaceOwner = { companyId: string; employeeId: string };
  type Profile = FaceOwner & { id: string; model: string; sealed: Uint8Array; referencePhoto: Uint8Array; noticeVersion: string; enrolledAt: Date };
  type Challenge = { companyId: string; employeeId: string | null; id: string; subject: string; profileId: string | null; turn: string; expiresAt: Date };
  type ChallengeFilter = Partial<Omit<Challenge, 'expiresAt'>> & { expiresAt?: { gt?: Date; lte?: Date } };
  const profiles = new Map<string, Profile>();
  const challenges = new Map<string, Challenge>();
  type ConsentRow = { id: string; companyId: string; employeeId: string; purpose: 'GEOLOCATION' | 'BIOMETRY'; noticeVersion: string; acceptedAt: Date; ip?: string | null };
  const privacyConsents = new Map<string, ConsentRow>();
  const revokedSessions = new Map<string, { tokenHash: string; expiresAt: Date }>();
  type TestFactor = { userId: string; sealedSecret: string; lastStep: number; recoveryHashes: string };
  const factors = new Map<string, TestFactor>();
  const attempts = new Map<string, number>();
  const ownerMatches = (row: FaceOwner, where: FaceOwner) => row.companyId === where.companyId && row.employeeId === where.employeeId;
  function challengeMatches(row: Challenge, filter: ChallengeFilter): boolean {
    const { expiresAt, ...fields } = filter;
    return Object.entries(fields).every(([key, value]) => row[key as keyof Challenge] === value) &&
      (!expiresAt?.gt || row.expiresAt > expiresAt.gt) && (!expiresAt?.lte || row.expiresAt <= expiresAt.lte);
  }
  type TestPeriod = {
    id: string; companyId: string; frequency: PayFrequency; start: Date; end: Date; status: 'OPEN' | 'CLOSED';
    ruleSetVersion: number; closedAt: Date | null; snapshot: unknown; lines: { employeeId: string }[];
  };
  type PeriodWhere = Lookup & {
    status?: TestPeriod['status']; start?: { lte: Date }; end?: { gte: Date };
    lines?: { some: { employeeId: string | { in: string[] } } };
  };
  type ClosePeriod = Omit<TestPeriod, 'id' | 'lines'> & { lines: { create: TestPeriod['lines'] } };
  const periods: TestPeriod[] = [];
  function matchesPeriod(row: TestPeriod, where: PeriodWhere) {
    const employee = where.lines?.some.employeeId;
    return row.companyId === where.companyId && (!where.id || row.id === where.id) &&
      (!where.status || row.status === where.status) && (!where.start || row.start <= where.start.lte) &&
      (!where.end || row.end >= where.end.gte) &&
      (!employee || row.lines.some(({ employeeId }) => typeof employee === 'string' ? employeeId === employee : employee.in.includes(employeeId)));
  }
  const client = {
    revokedSession: {
      findUnique: async ({ where }: { where: { tokenHash: string } }) => revokedSessions.get(where.tokenHash) ?? null,
      upsert: async ({ create }: { create: { tokenHash: string; expiresAt: Date } }) => revokedSessions.set(create.tokenHash, create),
      create: async ({ data }: { data: { tokenHash: string; expiresAt: Date } }) => {
        if (revokedSessions.has(data.tokenHash)) throw new Prisma.PrismaClientKnownRequestError('Reto duplicado', { code: 'P2002', clientVersion: 'test' });
        revokedSessions.set(data.tokenHash, data);
        return data;
      },
    },
    userMfa: {
      findUnique: async ({ where }: { where: { userId: string } }) => factors.get(where.userId) ?? null,
      create: async ({ data }: { data: TestFactor }) => {
        if (factors.has(data.userId)) throw new Prisma.PrismaClientKnownRequestError('Factor duplicado', { code: 'P2002', clientVersion: 'test' });
        factors.set(data.userId, data);
        return data;
      },
      updateMany: async ({ where, data }: {
        where: { userId: string; lastStep?: { lt: number }; recoveryHashes?: string };
        data: { lastStep?: number; recoveryHashes?: string };
      }) => {
        const factor = factors.get(where.userId);
        if (!factor || (where.lastStep && factor.lastStep >= where.lastStep.lt) ||
          (where.recoveryHashes && factor.recoveryHashes !== where.recoveryHashes)) {
          return { count: 0 };
        }
        if (data.lastStep !== undefined) factor.lastStep = data.lastStep;
        if (data.recoveryHashes) factor.recoveryHashes = data.recoveryHashes;
        return { count: 1 };
      },
    },
    mfaAttemptWindow: {
      upsert: async ({ create }: { create: { userId: string; endsAt: Date } }) => {
        const key = `${create.userId}:${create.endsAt.toISOString()}`;
        const count = (attempts.get(key) ?? 0) + 1;
        attempts.set(key, count);
        return { count };
      },
    },
    company: {
      findUnique: async ({ where }: { where: Lookup & { instanceSlot?: number } }) =>
        (where.id === companyId || where.instanceSlot === 1) ? { ...companyRecord, settings } : null,
      update: async ({ where, data }: {
        where: Lookup;
        data: Partial<Pick<typeof companyRecord, 'name' | 'rfc' | 'timezone'>>;
      }) => {
        if (where.id !== companyId) {
          throw new Prisma.PrismaClientKnownRequestError('Empresa no encontrada', { code: 'P2025', clientVersion: 'test' });
        }
        Object.assign(companyRecord, data);
        return { ...companyRecord, settings };
      },
    },
    companySettings: {
      findUnique: async ({ where }: { where: Lookup }) => (where.companyId === companyId ? settings : null),
      upsert: async ({ create }: { create: Pick<CompanySettingsDto, 'companyId'> & Partial<CompanySettingsDto> }) => {
        if (create.companyId !== companyId) throw new Prisma.PrismaClientKnownRequestError('Empresa no encontrada', { code: 'P2003', clientVersion: 'test' });
        settings = {
          weekStartsOn: 1,
          payrollOutputMode: 'INTERNAL',
          state: null,
          defaultPayFrequency: 'WEEKLY',
          optionalModules: { fieldVisits: false, offlineQueue: false, fakeGpsHeuristics: true, flexibleSchedules: false },
          ...settings,
          ...create,
        };
        return settings;
      },
    },
    payrollRuleSet: {
      findFirst: async ({ where }: { where: Lookup }) => rules.findLast((item) => item.companyId === where.companyId),
      create: async ({ data }: { data: Omit<(typeof rules)[number], 'id' | 'validFrom'> }) => {
        const item = { ...data, id: randomUUID(), validFrom: new Date() };
        rules.push(item);
        return item;
      },
    },
    payrollExportTemplate: {
      findUnique: async ({ where: { companyId_target } }: { where: TemplateKey }) =>
        exportTemplates.find((row) => row.companyId === companyId_target.companyId && row.target === companyId_target.target),
      upsert: async ({ where: { companyId_target }, create }: {
        where: TemplateKey; create: Omit<ExportTemplate, 'version'> & { companyId: string };
      }) => {
        const existing = exportTemplates.find((row) => row.companyId === companyId_target.companyId && row.target === companyId_target.target);
        if (existing) return Object.assign(existing, { config: create.config, version: existing.version + 1 });
        const row = { ...create, version: 1 };
        exportTemplates.push(row);
        return row;
      },
    },
    payrollBankLayout: {
      findUnique: async ({ where }: { where: { companyId: string } }) => bankLayouts.get(where.companyId),
      upsert: async ({ create }: { create: { companyId: string; config: BankLayout['config'] } }) => {
        const updated = { version: (bankLayouts.get(create.companyId)?.version ?? 0) + 1, config: create.config };
        bankLayouts.set(create.companyId, updated);
        return updated;
      },
    },
    payrollAccountingLayout: {
      findUnique: async ({ where }: { where: { companyId: string } }) => accountingLayouts.get(where.companyId),
      upsert: async ({ create }: { create: { companyId: string; config: AccountingLayout['config'] } }) => {
        const row = { version: (accountingLayouts.get(create.companyId)?.version ?? 0) + 1, config: create.config };
        accountingLayouts.set(create.companyId, row);
        return row;
      },
    },
    taxTable: {
      findMany: async ({ where }: { where: Lookup }) => taxTables.filter((table) => table.companyId === where.companyId),
      findFirst: async ({ where }: { where: Lookup & { validFrom?: { lte: Date }; validTo?: { gte: Date } } }) =>
        taxTables.findLast((table) => table.companyId === where.companyId &&
          (!where.validFrom || table.validFrom <= where.validFrom.lte) && (!where.validTo || table.validTo >= where.validTo.gte)),
      create: async ({ data }: { data: Omit<TestTaxTable, 'id'> }) => {
        const table = { id: randomUUID(), ...data };
        taxTables.push(table);
        return table;
      },
    },
    holiday: {
      findMany: async ({ where }: { where: { companyId: string; date?: { gte: Date; lte: Date } } }) =>
        holidays.filter((day) => day.companyId === where.companyId && (!where.date || (day.date >= where.date.gte && day.date <= where.date.lte))),
      upsert: async ({ create }: { create: (typeof holidays)[number] }) => {
        const row = holidays.find((day) => day.companyId === create.companyId && +day.date === +create.date);
        if (row) Object.assign(row, create);
        else holidays.push(create);
        return row ?? create;
      },
      deleteMany: async ({ where }: { where: { companyId: string; date: Date } }) => {
        const index = holidays.findIndex((day) => day.companyId === where.companyId && +day.date === +where.date);
        return { count: index >= 0 ? holidays.splice(index, 1).length : 0 };
      },
    },
    incident: {
      findUnique: async ({ where }: { where: Lookup }) =>
        incidents.find((item) => item.companyId === where.companyId && item.id === where.id),
      findMany: async ({ where }: { where: Lookup & { date: { gte: Date; lte: Date } } }) =>
        incidents.filter((item) => item.companyId === where.companyId && item.date >= where.date.gte && item.date <= where.date.lte),
      create: async ({ data }: { data: Omit<TestIncident, 'id' | 'justified' | 'justificationNote' | 'approvedBy'> }) => {
        const item = { ...data, id: randomUUID(), justified: false, justificationNote: null, approvedBy: null };
        incidents.push(item);
        return item;
      },
      update: async ({ where, data }: { where: Lookup; data: Partial<TestIncident> }) => {
        const item = incidents.find((row) => row.companyId === where.companyId && row.id === where.id);
        if (!item) throw new Prisma.PrismaClientKnownRequestError('Incidencia no encontrada', { code: 'P2025', clientVersion: 'test' });
        return Object.assign(item, data);
      },
    },
    leaveRecord: { findMany: async () => [] },
    payPeriod: {
      findMany: async ({ where }: { where: PeriodWhere }) => periods.filter((row) => matchesPeriod(row, where)),
      findFirst: async ({ where }: { where: PeriodWhere }) => periods.find((row) => matchesPeriod(row, where)),
      findUnique: async ({ where }: { where: PeriodWhere & { companyId_frequency_start_end?: Pick<TestPeriod, 'companyId' | 'frequency' | 'start' | 'end'> } }) => {
        const key = where.companyId_frequency_start_end;
        return key ? periods.find((item) =>
          item.companyId === key.companyId && item.frequency === key.frequency && +item.start === +key.start && +item.end === +key.end)
          : periods.find((item) => matchesPeriod(item, where));
      },
      create: async ({ data }: { data: ClosePeriod }) => {
        const row = { ...data, id: randomUUID(), lines: data.lines.create };
        periods.push(row);
        return row;
      },
      update: async ({ where, data }: {
        where: PeriodWhere;
        data: { status: TestPeriod['status']; closedAt: Date | null; snapshot: unknown; ruleSetVersion?: number; lines?: ClosePeriod['lines'] };
      }) => {
        const row = periods.find((item) => matchesPeriod(item, where));
        if (!row) throw new Error('Periodo de prueba no encontrado');
        const { lines, snapshot, ...fields } = data;
        return Object.assign(row, fields, { snapshot: snapshot === Prisma.DbNull ? null : snapshot, ...(lines && { lines: lines.create }) });
      },
    },
    payrollLine: {
      deleteMany: async ({ where }: { where: { periodId: string } }) => {
        const row = periods.find((item) => item.id === where.periodId);
        if (row) row.lines = [];
      },
    },
    branch: {
      findMany: async ({ where }: { where: Lookup }) =>
        branches.filter((item) => {
          const ids = typeof where.id === 'object' && 'in' in where.id ? where.id.in : null;
          return item.companyId === where.companyId &&
            (where.active === undefined || item.active === where.active) &&
            (!ids || ids.includes(item.id));
        }),
      findFirst: async ({ where }: { where: Lookup }) =>
        branches.find((item) => item.companyId === where.companyId && item.id === where.id && item.active),
      count: async ({ where }: { where: Lookup }) => {
        const ids = typeof where.id === 'object' && 'in' in where.id ? where.id.in : null;
        return branches.filter((item) =>
          item.companyId === where.companyId &&
          (where.active === undefined || item.active === where.active) &&
          (!ids || ids.includes(item.id))).length;
      },
      create: async ({ data }: { data: Omit<typeof branch, 'id' | 'active' | 'lat' | 'lng'> & { lat: number; lng: number } }) => {
        const item = { ...data, active: true, id: randomUUID(), lat: new Prisma.Decimal(data.lat), lng: new Prisma.Decimal(data.lng) };
        branches.push(item);
        return item;
      },
      update: async ({ where, data }: { where: Lookup; data: Partial<Omit<typeof branch, 'lat' | 'lng'>> & { lat?: number; lng?: number } }) => {
        const item = branches.find((row) => row.companyId === where.companyId && row.id === where.id);
        if (!item) throw new Prisma.PrismaClientKnownRequestError('Sucursal no encontrada', { code: 'P2025', clientVersion: 'test' });
        const { lat, lng, ...rest } = data;
        return Object.assign(item, rest, ...(lat !== undefined ? [{ lat: new Prisma.Decimal(lat) }] : []), ...(lng !== undefined ? [{ lng: new Prisma.Decimal(lng) }] : []));
      },
    },
    clientSite: {
      findMany: async ({ where }: { where: Lookup }) => clientSites.filter((item) => item.companyId === where.companyId),
      findFirst: async ({ where }: { where: Lookup }) =>
        clientSites.find((item) => item.companyId === where.companyId && item.id === where.id && (where.active === undefined || item.active === where.active)),
      create: async ({ data }: { data: { companyId: string; name: string; lat?: number | null; lng?: number | null; radiusMeters?: number } }) => {
        if (clientSites.some((s) => s.companyId === data.companyId && s.name === data.name)) {
          throw new Prisma.PrismaClientKnownRequestError('Cliente duplicado', { code: 'P2002', clientVersion: 'test' });
        }
        const item = {
          id: randomUUID(),
          companyId: data.companyId,
          name: data.name,
          lat: data.lat !== undefined && data.lat !== null ? new Prisma.Decimal(data.lat) : null,
          lng: data.lng !== undefined && data.lng !== null ? new Prisma.Decimal(data.lng) : null,
          radiusMeters: data.radiusMeters ?? 150,
          active: true,
        };
        clientSites.push(item);
        return item;
      },
      update: async ({ where, data }: { where: Lookup; data: Partial<{ name: string; lat: number | null; lng: number | null; radiusMeters: number; active: boolean }> }) => {
        const item = clientSites.find((row) => row.companyId === where.companyId && row.id === where.id);
        if (!item) throw new Prisma.PrismaClientKnownRequestError('Cliente no encontrado', { code: 'P2025', clientVersion: 'test' });
        const { lat, lng, ...rest } = data;
        return Object.assign(
          item,
          rest,
          ...(lat !== undefined ? [{ lat: lat !== null ? new Prisma.Decimal(lat) : null }] : []),
          ...(lng !== undefined ? [{ lng: lng !== null ? new Prisma.Decimal(lng) : null }] : []),
        );
      },
    },
    department: {
      findFirst: async () => null,
    },
    schedule: {
      findMany: async ({ where }: { where: Lookup }) => schedules.filter((item) => item.companyId === where.companyId),
      findFirst: async ({ where }: { where: Lookup }) =>
        schedules.find((item) => item.companyId === where.companyId && item.id === where.id),
      create: async ({ data }: { data: { companyId: string; name: string; days: { create: DayScheduleInput[] } } }) => {
        const item = { ...data, id: randomUUID(), days: data.days.create };
        schedules.push(item);
        return item;
      },
      update: async ({ where, data }: { where: Lookup; data: { name: string } }) => {
        const row = schedules.find((item) => item.companyId === where.companyId && item.id === where.id);
        if (!row) throw new Prisma.PrismaClientKnownRequestError('Horario no encontrado', { code: 'P2025', clientVersion: 'test' });
        return Object.assign(row, data);
      },
      findUniqueOrThrow: async ({ where }: { where: Lookup }) => schedules.find((item) => item.companyId === where.companyId && item.id === where.id),
    },
    scheduleDay: {
      upsert: async ({ create }: { create: DayScheduleInput & { scheduleId: string } }) => {
        const { scheduleId, ...day } = create;
        const schedule = schedules.find((item) => item.id === scheduleId);
        if (!schedule) throw new Error('Horario de prueba no encontrado');
        schedule.days = [...schedule.days.filter((item) => item.weekday !== day.weekday), day];
      },
    },
    employee: {
      findMany: async ({ where }: { where: Lookup }) =>
        employees.filter((item) => item.companyId === where.companyId && (where.active === undefined || item.active === where.active)),
      findFirst: async ({ where }: { where: Lookup }) =>
        employees.find((item) => item.companyId === where.companyId && item.active &&
          (where.id ? item.id === where.id : (!where.branchId || item.branchId === where.branchId) && item.number === where.number)),
      create: async ({ data }: { data: { companyId: string; branchId: string; number: string; name: string; dailySalary: number; scheduleId?: string | null; departmentId?: string | null; payFrequency?: PayFrequency | null; workMode?: WorkMode; allowedBranchIds?: string[] } }) => {
        if (employees.some((item) => item.companyId === data.companyId && item.number === data.number)) {
          throw new Prisma.PrismaClientKnownRequestError('Empleado duplicado', { code: 'P2002', clientVersion: 'test' });
        }
        const empBranch = branches.find((b) => b.id === data.branchId) ?? branch;
        const item = {
          id: randomUUID(),
          companyId: data.companyId,
          branchId: data.branchId,
          workMode: data.workMode ?? ('FIXED_BRANCH' as const),
          allowedBranchIds: data.allowedBranchIds ?? [],
          number: data.number,
          name: data.name,
          active: true,
          branch: empBranch,
          scheduleId: data.scheduleId ?? null,
          departmentId: data.departmentId ?? null,
          payFrequency: data.payFrequency ?? null,
          hiredAt: null,
          dailySalary: new Prisma.Decimal(data.dailySalary),
        };
        employees.push(item);
        return item;
      },
      update: async ({ where, data }: { where: Lookup; data: Partial<{ branchId: string; number: string; name: string; dailySalary: number; scheduleId: string | null; departmentId: string | null; payFrequency: PayFrequency | null; active: boolean }> }) => {
        const item = employees.find((row) => row.companyId === where.companyId && row.id === where.id);
        if (!item) throw new Prisma.PrismaClientKnownRequestError('Empleado no encontrado', { code: 'P2025', clientVersion: 'test' });
        const { dailySalary, branchId: nextBranchId, ...rest } = data;
        if (nextBranchId !== undefined) {
          const nextBranch = branches.find((b) => b.id === nextBranchId);
          if (nextBranch) Object.assign(item, { branchId: nextBranchId, branch: nextBranch });
        }
        return Object.assign(item, rest, ...(dailySalary !== undefined ? [{ dailySalary: new Prisma.Decimal(dailySalary) }] : []));
      },
    },
    faceProfile: {
      findUnique: async ({ where }: { where: FaceOwner }) => {
        const row = profiles.get(where.employeeId);
        return row && ownerMatches(row, where) ? row : null;
      },
      findMany: async ({ where }: { where: { companyId: string; model?: string } }) =>
        [...profiles.values()].filter((row) => row.companyId === where.companyId && (!where.model || row.model === where.model)),
      create: async ({ data }: { data: Omit<Profile, 'id' | 'enrolledAt'> }) => {
        const row = { ...data, id: randomUUID(), enrolledAt: new Date() };
        profiles.set(row.employeeId, row);
        return row;
      },
      deleteMany: async ({ where }: { where: FaceOwner }) => {
        const row = profiles.get(where.employeeId);
        return { count: row && ownerMatches(row, where) && profiles.delete(row.employeeId) ? 1 : 0 };
      },
    },
    privacyConsent: {
      findMany: async ({ where }: { where: FaceOwner }) =>
        [...privacyConsents.values()].filter((row) => ownerMatches(row, where)),
      upsert: async ({ where, create, update }: {
        where: { companyId_employeeId_purpose: FaceOwner & { purpose: ConsentRow['purpose'] } };
        create: Omit<ConsentRow, 'id' | 'acceptedAt'>;
        update: Partial<ConsentRow>;
      }) => {
        const key = `${where.companyId_employeeId_purpose.companyId}:${where.companyId_employeeId_purpose.employeeId}:${where.companyId_employeeId_purpose.purpose}`;
        const existing = privacyConsents.get(key);
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        const created: ConsentRow = { ...create, id: randomUUID(), acceptedAt: new Date() };
        privacyConsents.set(key, created);
        return created;
      },
      deleteMany: async ({ where }: { where: FaceOwner }) => {
        let count = 0;
        for (const [key, row] of privacyConsents.entries()) {
          if (ownerMatches(row, where)) {
            privacyConsents.delete(key);
            count += 1;
          }
        }
        return { count };
      },
    },
    faceChallenge: {
      findFirst: async ({ where }: { where: ChallengeFilter }) =>
        [...challenges.values()].find((row) => challengeMatches(row, where)) ?? null,
      create: async ({ data }: { data: Omit<Challenge, 'id'> }) => {
        const row = { ...data, id: randomUUID() };
        challenges.set(row.id, row);
        return row;
      },
      deleteMany: async ({ where }: { where: ChallengeFilter & { OR?: ChallengeFilter[] } }) => {
        const { OR, ...filter } = where;
        const selected = [...challenges.values()].filter((row) =>
          challengeMatches(row, filter) && (!OR || OR.some((term) => challengeMatches(row, term))));
        selected.forEach((row) => challenges.delete(row.id));
        return { count: selected.length };
      },
    },
    user: {
      findUnique: async ({ where }: { where: Lookup & { credentialVersion: number } }) =>
        users.find((user) => where.id === user.id && where.companyId === user.companyId && user.active &&
          user.role === 'EMPLOYEE' && (user.credentialVersion ?? 0) === where.credentialVersion && !user.temporaryPasswordExpiresAt) ?? null,
      findFirst: async ({ where }: { where: { companyId: string; employeeId: string; role: string } }) => {
        const row = users.find((user) => user.companyId === where.companyId && user.employeeId === where.employeeId && user.role === where.role);
        return row ? { ...row, credentialVersion: row.credentialVersion ?? 0, temporaryPasswordExpiresAt: row.temporaryPasswordExpiresAt ?? null } : null;
      },
      create: async ({ data }: { data: Omit<TestUser, 'id' | 'active'> }) => {
        if (users.some((user) => user.email === data.email || user.employeeId === data.employeeId)) {
          throw new Prisma.PrismaClientKnownRequestError('Cuenta duplicada', { code: 'P2002', clientVersion: 'test' });
        }
        const row = { ...data, id: randomUUID(), active: true, credentialVersion: 0 };
        users.push(row);
        return row;
      },
      update: async ({ where, data }: {
        where: { id: string; credentialVersion: number };
        data: Pick<TestUser, 'email' | 'name' | 'passwordHash' | 'temporaryPasswordExpiresAt'>;
      }) => {
        const row = users.find((user) => user.id === where.id && (user.credentialVersion ?? 0) === where.credentialVersion);
        if (!row) throw new Prisma.PrismaClientKnownRequestError('Cuenta no encontrada', { code: 'P2025', clientVersion: 'test' });
        if (users.some((user) => user.id !== row.id && user.email === data.email)) {
          throw new Prisma.PrismaClientKnownRequestError('Correo duplicado', { code: 'P2002', clientVersion: 'test' });
        }
        return Object.assign(row, data, { credentialVersion: where.credentialVersion + 1 });
      },
    },
    device: {
      findMany: async ({ where }: { where: Lookup }) =>
        devices
          .filter((item) => item.companyId === where.companyId)
          .map(({ tokenHash: _omit, ...publicDevice }) => publicDevice),
      create: async ({ data }: { data: Omit<(typeof devices)[number], 'id' | 'active' | 'lastSeenAt'> }) => {
        const item = { ...data, id: randomUUID(), active: true, lastSeenAt: null };
        devices.push(item);
        const { tokenHash: _omit, ...publicDevice } = item;
        return publicDevice;
      },
      findUnique: async ({ where }: { where: { tokenHash: string } }) =>
        devices.find((item) => item.tokenHash === where.tokenHash && item.active),
      update: async ({ where, data }: { where: { id: string }; data: { lastSeenAt?: Date; active?: boolean } }) => {
        const item = devices.find((row) => row.id === where.id);
        if (item) Object.assign(item, data);
        return item;
      },
      updateMany: async ({ where, data }: { where: Lookup; data: { active: boolean } }) => {
        let count = 0;
        for (const item of devices) {
          if (item.id === where.id && item.companyId === where.companyId) {
            item.active = data.active;
            count += 1;
          }
        }
        return { count };
      },
    },
    punch: {
      count: async ({ where }: { where: { companyId: string; employeeId: string; status: string } }) =>
        punches.filter((row) => row.companyId === where.companyId && row.employeeId === where.employeeId && row.status === where.status).length,
      findFirst: async ({ where }: { where: { id: string; companyId: string } }) =>
        punches.find((row) => row.id === where.id && row.companyId === where.companyId) ?? null,
      findUnique: async ({ where }: { where:
        { companyId_offlineId: { companyId: string; offlineId: string } } |
        { companyId_employeeId_offlineId: FaceOwner & { offlineId: string } } |
        { companyId_deviceId_offlineId: { companyId: string; deviceId: string; offlineId: string } } }) => {
        if ('companyId_offlineId' in where) {
          const key = where.companyId_offlineId;
          return punches.find((row) => row.companyId === key.companyId && row.offlineId === key.offlineId) ?? null;
        }
        if ('companyId_employeeId_offlineId' in where) {
          const owner = where.companyId_employeeId_offlineId;
          return punches.find((row) => ownerMatches(row, owner) && row.offlineId === owner.offlineId) ?? null;
        }
        const device = where.companyId_deviceId_offlineId;
        return punches.find((row) => row.companyId === device.companyId && row.deviceId === device.deviceId &&
          row.offlineId === device.offlineId) ?? null;
      },
      findMany: async ({ where }: { where: PunchWhere }) => punches.filter((item) =>
        item.companyId === where.companyId && (!where.employeeId || item.employeeId === where.employeeId) &&
        item.status !== where.status?.not && (!where.status?.in || where.status.in.includes(item.status)) &&
        (where.offlineCapturedAt !== null || !item.offlineCapturedAt) &&
        (!where.at || within(item.at, where.at)) &&
        (!where.OR || where.OR.some((range) => range.offlineCapturedAt
          ? item.offlineCapturedAt && within(item.offlineCapturedAt, range.offlineCapturedAt)
          : !item.offlineCapturedAt && range.at && within(item.at, range.at)))),
      create: async ({ data }: { data: TestPunch }) => {
        const item = { accuracy: null, distanceM: null, ...data, id: randomUUID(), lat: data.lat == null ? null : new Prisma.Decimal(data.lat), lng: data.lng == null ? null : new Prisma.Decimal(data.lng) };
        punches.push(item);
        return item;
      },
      update: async ({ where, data }: { where: Lookup & { status: string }; data: Partial<TestPunch> }) => {
        const row = punches.find((item) => item.companyId === where.companyId && item.id === where.id && item.status === where.status);
        if (!row) throw new Prisma.PrismaClientKnownRequestError('Checada no encontrada', { code: 'P2025', clientVersion: 'test' });
        const { status, reason, reviewPhoto } = data;
        return Object.assign(row, { status, reason, ...(reviewPhoto !== undefined && { reviewPhoto }) });
      },
    },
    auditLog: { create: async () => undefined },
    outboxEvent: { create: async ({ data }: { data: (typeof outbox)[number] }) => outbox.push(data) },
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => run(client),
  };
  return {
    deps: {
      db: client as unknown as PrismaClient,
      users: {
        findByEmail: async (email) => users.find((user) => user.email === email) ?? null,
        findById: async (id) => users.find((user) => user.id === id) ?? null,
        replacePassword: async (id, version, hash) => {
          const user = users.find((item) => item.id === id && item.active && (item.credentialVersion ?? 0) === version);
          if (!user) return false;
          Object.assign(user, { passwordHash: hash, temporaryPasswordExpiresAt: null, credentialVersion: version + 1 });
          return true;
        },
      },
    },
    outbox,
  };
}
