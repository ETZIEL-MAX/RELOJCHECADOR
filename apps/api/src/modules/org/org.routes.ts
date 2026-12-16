import {
  BranchSchema, CreateBranchSchema, UpdateBranchSchema,
  ClientSiteSchema, CreateClientSiteSchema, UpdateClientSiteSchema,
  CompanyProfileSchema, UpdateCompanyProfileSchema,
  EmployeeSchema, CreateEmployeeSchema, UpdateEmployeeSchema,
  CompanySettingsSchema, OptionalModulesSchema, UpdateCompanySettingsSchema,
  EmployeeImportRequestSchema, EmployeeImportResultSchema, type EmployeeImportResult,
} from '@relochecador/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { PrismaClient } from '../../db.js';
import { Prisma } from '../../generated/prisma/client.js';
import { employeeBranchIds } from './employee-branches.js';
import { parseEmployeeFile } from './employee-import.js';

const idParams = z.object({ id: z.uuid() });
const employeeReferences = {
  branchId: z.uuid(),
  departmentId: z.uuid().nullable().optional(),
  scheduleId: z.uuid().nullable().optional(),
  allowedBranchIds: z.uuid().array().optional(),
};
const createEmployee = CreateEmployeeSchema.extend(employeeReferences);
const updateEmployee = UpdateEmployeeSchema.extend({
  ...employeeReferences,
  branchId: employeeReferences.branchId.optional(),
});

function branchDto<T extends { lat: Prisma.Decimal; lng: Prisma.Decimal }>(row: T) {
  return { ...row, lat: row.lat.toNumber(), lng: row.lng.toNumber() };
}

function clientSiteDto<T extends { lat: Prisma.Decimal | null; lng: Prisma.Decimal | null }>(row: T) {
  return { ...row, lat: row.lat?.toNumber() ?? null, lng: row.lng?.toNumber() ?? null };
}

function employeeDto<T extends { dailySalary: Prisma.Decimal; allowedBranchIds: Prisma.JsonValue }>(row: T) {
  return { ...row, dailySalary: row.dailySalary.toNumber(), allowedBranchIds: employeeBranchIds(row.allowedBranchIds) };
}

function settingsDto(companyId: string, row?: {
  companyId: string;
  defaultPayFrequency: 'WEEKLY' | 'BIWEEKLY';
  weekStartsOn: number;
  payrollOutputMode: 'CONTPAQI' | 'NOI' | 'INTERNAL';
  state: string | null;
  optionalModules?: unknown;
} | null) {
  const modules = OptionalModulesSchema.safeParse(row?.optionalModules ?? {});
  return {
    companyId,
    defaultPayFrequency: row?.defaultPayFrequency ?? ('WEEKLY' as const),
    weekStartsOn: row?.weekStartsOn ?? 1,
    payrollOutputMode: row?.payrollOutputMode ?? ('INTERNAL' as const),
    state: row?.state ?? null,
    optionalModules: modules.success ? modules.data : OptionalModulesSchema.parse({}),
  };
}

async function referencesExist(
  db: Prisma.TransactionClient,
  companyId: string,
  input: {
    branchId?: string | undefined;
    departmentId?: string | null | undefined;
    scheduleId?: string | null | undefined;
    allowedBranchIds?: string[] | undefined;
  },
) {
  const allowedIds = [...new Set(input.allowedBranchIds ?? [])];
  const [branch, department, schedule, allowedCount] = await Promise.all([
    input.branchId ? db.branch.findFirst({ where: { id: input.branchId, companyId, active: true } }) : true,
    input.departmentId ? db.department.findFirst({ where: { id: input.departmentId, companyId } }) : true,
    input.scheduleId ? db.schedule.findFirst({ where: { id: input.scheduleId, companyId } }) : true,
    allowedIds.length ? db.branch.count({ where: { companyId, active: true, id: { in: allowedIds } } }) : 0,
  ]);
  return Boolean(branch && department && schedule && allowedCount === allowedIds.length);
}

function validTimezone(timezone: string) {
  try {
    new Intl.DateTimeFormat('es-MX', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export const orgRoutes: FastifyPluginAsyncZod<{ db: PrismaClient }> = async (app, { db }) => {
  const read = [app.authenticate, app.requireRole('HR', 'SUPERVISOR')];
  const write = [app.authenticate, app.requireRole('HR')];

  app.get('/company', { preHandler: read, schema: { response: { 200: CompanyProfileSchema } } }, async (req) => {
    const company = await db.company.findUnique({ where: { id: req.user.companyId }, include: { settings: true } });
    if (!company) throw app.httpErrors.notFound('Empresa no encontrada');
    return {
      id: company.id,
      name: company.name,
      rfc: company.rfc,
      legalName: company.legalName,
      employerRegistration: company.employerRegistration,
      timezone: company.timezone,
      state: company.settings?.state ?? null,
      weekStartsOn: company.settings?.weekStartsOn ?? 1,
    };
  });

  app.patch('/company', {
    preHandler: write,
    schema: {
      body: UpdateCompanyProfileSchema.refine((input) => Object.values(input).some((value) => value !== undefined)),
      response: { 200: CompanyProfileSchema },
    },
  }, async (req) => {
    const companyId = req.user.companyId;
    const { name, rfc, legalName, employerRegistration, timezone, state, weekStartsOn } = req.body;
    if (timezone !== undefined && !validTimezone(timezone)) {
      throw app.httpErrors.badRequest('Zona horaria no válida');
    }
    try {
      return await db.$transaction(async (tx) => {
        const updatedCompany = await tx.company.update({
          where: { id: companyId },
          data: {
            ...(name !== undefined && { name }),
            ...(rfc !== undefined && { rfc }),
            ...(legalName !== undefined && { legalName }),
            ...(employerRegistration !== undefined && { employerRegistration }),
            ...(timezone !== undefined && { timezone }),
          },
          include: { settings: true },
        });
        const settingsPatch = {
          ...(state !== undefined && { state }),
          ...(weekStartsOn !== undefined && { weekStartsOn }),
        };
        const updatedSettings = Object.keys(settingsPatch).length > 0
          ? await tx.companySettings.upsert({
            where: { companyId },
            create: { companyId, ...settingsPatch },
            update: settingsPatch,
          })
          : updatedCompany.settings;
        await tx.auditLog.create({
          data: {
            companyId,
            actorId: req.user.sub,
            ip: req.ip,
            action: 'company.updated',
            entity: 'Company',
            entityId: companyId,
            data: req.body,
          },
        });
        return {
          id: updatedCompany.id,
          name: updatedCompany.name,
          rfc: updatedCompany.rfc,
          legalName: updatedCompany.legalName,
          employerRegistration: updatedCompany.employerRegistration,
          timezone: updatedCompany.timezone,
          state: updatedSettings?.state ?? null,
          weekStartsOn: updatedSettings?.weekStartsOn ?? 1,
        };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2025') throw app.httpErrors.notFound('Empresa no encontrada');
        if (error.code === 'P2002') throw app.httpErrors.conflict('El RFC ya está registrado');
      }
      throw error;
    }
  });

  app.get('/company/settings', { preHandler: write, schema: { response: { 200: CompanySettingsSchema } } }, async (req) => {
    const companyId = req.user.companyId;
    const company = await db.company.findUnique({ where: { id: companyId }, include: { settings: true } });
    if (!company) throw app.httpErrors.notFound('Empresa no encontrada');
    return settingsDto(companyId, company.settings);
  });

  app.patch('/company/settings', {
    preHandler: write,
    schema: {
      body: UpdateCompanySettingsSchema.pick({ defaultPayFrequency: true, payrollOutputMode: true, optionalModules: true })
        .refine((input) => Boolean(input.defaultPayFrequency || input.payrollOutputMode || input.optionalModules)),
      response: { 200: CompanySettingsSchema },
    },
  }, async (req) => {
    const companyId = req.user.companyId;
    const { optionalModules, ...settings } = req.body;
    if (settings.payrollOutputMode && settings.payrollOutputMode !== 'INTERNAL') {
      const template = await db.payrollExportTemplate.findUnique({
        where: { companyId_target: { companyId, target: settings.payrollOutputMode } },
      });
      if (!template) throw app.httpErrors.conflict('Valida y guarda la plantilla de este modo primero');
    }
    try {
      const existing = optionalModules
        ? await db.companySettings.findUnique({ where: { companyId } })
        : null;
      const mergedModules = optionalModules
        ? { ...settingsDto(companyId, existing).optionalModules, ...optionalModules }
        : undefined;
      const payload = {
        ...settings,
        ...(mergedModules && { optionalModules: mergedModules as Prisma.InputJsonValue }),
      };
      return settingsDto(companyId, await db.companySettings.upsert({
        where: { companyId }, create: { companyId, ...payload }, update: payload,
      }));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw app.httpErrors.notFound('Empresa no encontrada');
      }
      throw error;
    }
  });

  app.get('/branches', { preHandler: read, schema: { response: { 200: BranchSchema.array() } } }, async (req) => {
    const rows = await db.branch.findMany({ where: { companyId: req.user.companyId }, orderBy: { name: 'asc' } });
    return rows.map(branchDto);
  });

  app.post('/branches', {
    preHandler: write,
    schema: { body: CreateBranchSchema, response: { 201: BranchSchema } },
  }, async (req, reply) => {
    try {
      const branch = await db.branch.create({ data: { ...req.body, companyId: req.user.companyId } });
      return reply.code(201).send(branchDto(branch));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw app.httpErrors.conflict('Ya existe una sucursal con ese nombre');
      }
      throw error;
    }
  });

  app.patch('/branches/:id', {
    preHandler: write,
    schema: { params: idParams, body: UpdateBranchSchema, response: { 200: BranchSchema } },
  }, async (req) => {
    try {
      return branchDto(await db.branch.update({
        where: { id: req.params.id, companyId: req.user.companyId },
        data: req.body,
      }));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2025') throw app.httpErrors.notFound('Sucursal no encontrada');
        if (error.code === 'P2002') throw app.httpErrors.conflict('Ya existe una sucursal con ese nombre');
      }
      throw error;
    }
  });

  app.get('/employees', { preHandler: write, schema: { response: { 200: EmployeeSchema.array() } } }, async (req) => {
    const rows = await db.employee.findMany({ where: { companyId: req.user.companyId }, orderBy: { number: 'asc' } });
    return rows.map(employeeDto);
  });

  app.post('/employees', {
    preHandler: write,
    schema: { body: createEmployee, response: { 201: EmployeeSchema } },
  }, async (req, reply) => {
    const { companyId } = req.user;
    try {
      const employee = await db.$transaction(async (tx) => {
        if (!await referencesExist(tx, companyId, req.body)) {
          throw app.httpErrors.badRequest('La sucursal, el departamento o el horario no son válidos');
        }
        const row = await tx.employee.create({ data: { ...req.body, companyId } });
        await tx.outboxEvent.create({
          data: { companyId, type: 'employee.created', payload: { employeeId: row.id } },
        });
        return row;
      });
      return reply.code(201).send(employeeDto(employee));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw app.httpErrors.conflict('Ya existe un empleado con ese número');
      }
      throw error;
    }
  });

  // Importa empleados desde el Excel o CSV de CONTPAQi Nóminas. Solo crea a los que faltan; nunca cambia a los existentes.
  app.post('/employees/import', {
    preHandler: write,
    bodyLimit: 2_000_000,
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: { body: EmployeeImportRequestSchema.extend({ branchId: z.uuid() }), response: { 200: EmployeeImportResultSchema } },
  }, async (req) => {
    const { companyId } = req.user;
    const { branchId, defaultSalary, apply } = req.body;
    let parsed;
    try { parsed = await parseEmployeeFile(req.body.fileName, Buffer.from(req.body.file, 'base64')); }
    catch (error) { throw app.httpErrors.badRequest(error instanceof Error ? error.message : 'No se pudo leer el archivo'); }
    const result = await db.$transaction(async (tx): Promise<EmployeeImportResult> => {
      if (!await referencesExist(tx, companyId, { branchId })) throw app.httpErrors.badRequest('La sucursal no es válida');
      const existing = new Set((await tx.employee.findMany({ where: { companyId }, select: { number: true } })).map((row) => row.number));
      const seen = new Set<string>();
      const rows: EmployeeImportResult['rows'] = [];
      let created = 0;
      for (const item of parsed) {
        const salary = item.dailySalary ?? defaultSalary ?? null;
        const base = { line: item.line, number: item.number, name: item.name, dailySalary: salary };
        let problem: string | null = null;
        if (!item.number || item.number.length > 30) problem = 'Falta la clave del empleado (o tiene más de 30 caracteres)';
        else if (!item.name || item.name.length > 120) problem = 'Falta el nombre (o tiene más de 120 caracteres)';
        else if (seen.has(item.number)) problem = 'La clave se repite en el archivo';
        else if (salary === null) problem = 'Falta el sueldo diario: agrégalo en el archivo o escribe uno general';
        seen.add(item.number);
        if (problem) { rows.push({ ...base, status: 'ERROR', message: problem }); continue; }
        if (existing.has(item.number)) { rows.push({ ...base, status: 'EXISTS', message: 'Ya existe; no se modifica' }); continue; }
        if (apply) {
          const row = await tx.employee.create({ data: { companyId, branchId, number: item.number, name: item.name, dailySalary: salary! } });
          await tx.outboxEvent.create({ data: { companyId, type: 'employee.created', payload: { employeeId: row.id } } });
          created++;
        }
        rows.push({ ...base, status: 'NEW', message: null });
      }
      if (apply) {
        await tx.auditLog.create({
          data: { companyId, actorId: req.user.sub, ip: req.ip, action: 'employees.imported', entity: 'Employee', entityId: branchId, data: { created, file: req.body.fileName } },
        });
      }
      return { applied: apply, created, rows };
    });
    return result;
  });

  app.patch('/employees/:id', {
    preHandler: write,
    schema: { params: idParams, body: updateEmployee, response: { 200: EmployeeSchema } },
  }, async (req) => {
    const { companyId } = req.user;
    try {
      const employee = await db.$transaction(async (tx) => {
        if (!await referencesExist(tx, companyId, req.body)) {
          throw app.httpErrors.badRequest('La sucursal, el departamento o el horario no son válidos');
        }
        const before = req.body.pinEnabled === undefined ? null
          : await tx.employee.findFirst({ where: { id: req.params.id, companyId }, select: { pinEnabled: true } });
        const updated = await tx.employee.update({ where: { id: req.params.id, companyId }, data: req.body });
        if (before && before.pinEnabled !== updated.pinEnabled) await tx.auditLog.create({
          data: { companyId, actorId: req.user.sub, action: req.body.pinEnabled ? 'employee.pin_enabled' : 'employee.pin_disabled', entity: 'Employee', entityId: updated.id },
        });
        if (req.body.active === false) {
          const owner = { companyId, employeeId: updated.id };
          await tx.faceChallenge.deleteMany({ where: owner });
          await tx.privacyConsent?.deleteMany?.({ where: owner });
          const removed = await tx.faceProfile.deleteMany({ where: owner });
          if (removed.count) await tx.auditLog.create({
            data: { companyId, actorId: req.user.sub, action: 'employee.face_revoked', entity: 'Employee', entityId: updated.id },
          });
        }
        return updated;
      });
      return employeeDto(employee);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2025') throw app.httpErrors.notFound('Empleado no encontrado');
        if (error.code === 'P2002') throw app.httpErrors.conflict('Ya existe un empleado con ese número');
      }
      throw error;
    }
  });

  app.get('/client-sites', {
    preHandler: [app.authenticate],
    schema: { response: { 200: ClientSiteSchema.array() } },
  }, async (req) => {
    const rows = await db.clientSite.findMany({ where: { companyId: req.user.companyId }, orderBy: { name: 'asc' } });
    return rows.map(clientSiteDto);
  });

  app.post('/client-sites', {
    preHandler: write,
    schema: { body: CreateClientSiteSchema, response: { 201: ClientSiteSchema } },
  }, async (req, reply) => {
    try {
      const row = await db.clientSite.create({ data: { ...req.body, companyId: req.user.companyId } });
      return reply.code(201).send(clientSiteDto(row));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw app.httpErrors.conflict('Ya existe un cliente con ese nombre');
      }
      throw error;
    }
  });

  app.patch('/client-sites/:id', {
    preHandler: write,
    schema: { params: idParams, body: UpdateClientSiteSchema, response: { 200: ClientSiteSchema } },
  }, async (req) => {
    try {
      return clientSiteDto(await db.clientSite.update({
        where: { id: req.params.id, companyId: req.user.companyId },
        data: req.body,
      }));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2025') throw app.httpErrors.notFound('Cliente no encontrado');
        if (error.code === 'P2002') throw app.httpErrors.conflict('Ya existe un cliente con ese nombre');
      }
      throw error;
    }
  });
};
