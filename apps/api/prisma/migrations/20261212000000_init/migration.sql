-- pgvector para embeddings faciales (fase 2)
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'HR', 'SUPERVISOR', 'EMPLOYEE');

-- CreateEnum
CREATE TYPE "PayFrequency" AS ENUM ('WEEKLY', 'BIWEEKLY');

-- CreateEnum
CREATE TYPE "PayrollOutputMode" AS ENUM ('CONTPAQI', 'NOI', 'INTERNAL');

-- CreateEnum
CREATE TYPE "PunchType" AS ENUM ('IN', 'OUT', 'BREAK_IN', 'BREAK_OUT');

-- CreateEnum
CREATE TYPE "PunchStatus" AS ENUM ('OK', 'REJECTED', 'REVIEW');

-- CreateEnum
CREATE TYPE "IncidentKind" AS ENUM ('LATE', 'ABSENCE', 'EARLY_LEAVE', 'MISSING_PUNCH', 'OVERTIME');

-- CreateEnum
CREATE TYPE "EarlyLeaveMode" AS ENUM ('PROPORTIONAL', 'INCIDENT_ONLY', 'NONE');

-- CreateEnum
CREATE TYPE "PeriodStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateTable
CREATE TABLE "auth_users" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "auth_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "auth_devices" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastSeenAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auth_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org_companies" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "rfc" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'America/Mexico_City',
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "org_companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org_company_settings" (
    "companyId" UUID NOT NULL,
    "defaultPayFrequency" "PayFrequency" NOT NULL DEFAULT 'WEEKLY',
    "weekStartsOn" SMALLINT NOT NULL DEFAULT 1,
    "payrollOutputMode" "PayrollOutputMode" NOT NULL DEFAULT 'INTERNAL',
    "state" TEXT,

    CONSTRAINT "org_company_settings_pkey" PRIMARY KEY ("companyId")
);

-- CreateTable
CREATE TABLE "org_branches" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "lat" DECIMAL(9,6) NOT NULL,
    "lng" DECIMAL(9,6) NOT NULL,
    "radiusMeters" INTEGER NOT NULL DEFAULT 100,
    "maxAccuracyMeters" INTEGER NOT NULL DEFAULT 100,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "org_branches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org_departments" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "org_departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "org_employees" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "departmentId" UUID,
    "number" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "dailySalary" DECIMAL(12,2) NOT NULL,
    "payFrequency" "PayFrequency",
    "scheduleId" UUID,
    "hiredAt" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "org_employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sch_schedules" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sch_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sch_schedule_days" (
    "scheduleId" UUID NOT NULL,
    "weekday" SMALLINT NOT NULL,
    "inTime" TEXT,
    "outTime" TEXT,
    "breakMin" INTEGER NOT NULL DEFAULT 0,
    "isRestDay" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "sch_schedule_days_pkey" PRIMARY KEY ("scheduleId","weekday")
);

-- CreateTable
CREATE TABLE "sch_holidays" (
    "companyId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "sch_holidays_pkey" PRIMARY KEY ("companyId","date")
);

-- CreateTable
CREATE TABLE "att_punches" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "branchId" UUID NOT NULL,
    "type" "PunchType" NOT NULL,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lat" DECIMAL(9,6) NOT NULL,
    "lng" DECIMAL(9,6) NOT NULL,
    "accuracy" DOUBLE PRECISION NOT NULL,
    "distanceM" DOUBLE PRECISION NOT NULL,
    "faceScore" DOUBLE PRECISION,
    "livenessScore" DOUBLE PRECISION,
    "photoUrl" TEXT,
    "deviceId" UUID,
    "status" "PunchStatus" NOT NULL,
    "reason" TEXT,

    CONSTRAINT "att_punches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inc_incidents" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "date" DATE NOT NULL,
    "kind" "IncidentKind" NOT NULL,
    "minutes" INTEGER NOT NULL DEFAULT 0,
    "justified" BOOLEAN NOT NULL DEFAULT false,
    "justificationNote" TEXT,
    "approvedBy" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "inc_incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_rule_sets" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "departmentId" UUID,
    "version" INTEGER NOT NULL,
    "toleranceMin" INTEGER NOT NULL DEFAULT 10,
    "lateFromMin" INTEGER NOT NULL DEFAULT 11,
    "severeLateMin" INTEGER NOT NULL DEFAULT 30,
    "latesPerAbsence" INTEGER NOT NULL DEFAULT 3,
    "absenceDeductsSeventhDay" BOOLEAN NOT NULL DEFAULT true,
    "missingPunchIsAbsence" BOOLEAN NOT NULL DEFAULT false,
    "earlyLeaveMode" "EarlyLeaveMode" NOT NULL DEFAULT 'PROPORTIONAL',
    "overtimeDoubleHours" DOUBLE PRECISION NOT NULL DEFAULT 9,
    "holidayMultiplier" DOUBLE PRECISION NOT NULL DEFAULT 3,
    "validFrom" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_rule_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_periods" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "frequency" "PayFrequency" NOT NULL,
    "start" DATE NOT NULL,
    "end" DATE NOT NULL,
    "status" "PeriodStatus" NOT NULL DEFAULT 'OPEN',
    "ruleSetVersion" INTEGER NOT NULL,
    "closedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_lines" (
    "id" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "dailySalary" DECIMAL(12,2) NOT NULL,
    "paidDays" DOUBLE PRECISION NOT NULL,
    "absences" INTEGER NOT NULL,
    "lates" INTEGER NOT NULL,
    "absencesFromLates" INTEGER NOT NULL,
    "absenceDeduction" DECIMAL(12,2) NOT NULL,
    "earlyLeaveMinutes" INTEGER NOT NULL,
    "earlyLeaveDeduction" DECIMAL(12,2) NOT NULL,
    "overtimeDoubleHours" DOUBLE PRECISION NOT NULL,
    "overtimeTripleHours" DOUBLE PRECISION NOT NULL,
    "overtimePay" DECIMAL(12,2) NOT NULL,
    "holidayWorkedDays" INTEGER NOT NULL,
    "holidayExtraPay" DECIMAL(12,2) NOT NULL,
    "netVariablePay" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "pay_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox" (
    "id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "companyId" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatchedAt" TIMESTAMPTZ,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,

    CONSTRAINT "outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" BIGSERIAL NOT NULL,
    "companyId" UUID,
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "data" JSONB,
    "ip" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "auth_users_employeeId_key" ON "auth_users"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "auth_users_email_key" ON "auth_users"("email");

-- CreateIndex
CREATE INDEX "auth_users_companyId_idx" ON "auth_users"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "auth_devices_tokenHash_key" ON "auth_devices"("tokenHash");

-- CreateIndex
CREATE INDEX "auth_devices_companyId_idx" ON "auth_devices"("companyId");

-- CreateIndex
CREATE INDEX "auth_devices_branchId_idx" ON "auth_devices"("branchId");

-- CreateIndex
CREATE UNIQUE INDEX "org_companies_rfc_key" ON "org_companies"("rfc");

-- CreateIndex
CREATE INDEX "org_branches_companyId_idx" ON "org_branches"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "org_branches_companyId_name_key" ON "org_branches"("companyId", "name");

-- CreateIndex
CREATE INDEX "org_departments_companyId_idx" ON "org_departments"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "org_departments_companyId_name_key" ON "org_departments"("companyId", "name");

-- CreateIndex
CREATE INDEX "org_employees_companyId_idx" ON "org_employees"("companyId");

-- CreateIndex
CREATE INDEX "org_employees_branchId_idx" ON "org_employees"("branchId");

-- CreateIndex
CREATE INDEX "org_employees_departmentId_idx" ON "org_employees"("departmentId");

-- CreateIndex
CREATE UNIQUE INDEX "org_employees_companyId_number_key" ON "org_employees"("companyId", "number");

-- CreateIndex
CREATE INDEX "sch_schedules_companyId_idx" ON "sch_schedules"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "sch_schedules_companyId_name_key" ON "sch_schedules"("companyId", "name");

-- CreateIndex
CREATE INDEX "att_punches_companyId_at_idx" ON "att_punches"("companyId", "at");

-- CreateIndex
CREATE INDEX "att_punches_employeeId_at_idx" ON "att_punches"("employeeId", "at");

-- CreateIndex
CREATE INDEX "inc_incidents_companyId_date_idx" ON "inc_incidents"("companyId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "inc_incidents_employeeId_date_kind_key" ON "inc_incidents"("employeeId", "date", "kind");

-- CreateIndex
CREATE INDEX "pay_rule_sets_companyId_validFrom_idx" ON "pay_rule_sets"("companyId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "pay_rule_sets_companyId_version_key" ON "pay_rule_sets"("companyId", "version");

-- CreateIndex
CREATE INDEX "pay_periods_companyId_start_idx" ON "pay_periods"("companyId", "start");

-- CreateIndex
CREATE UNIQUE INDEX "pay_periods_companyId_frequency_start_end_key" ON "pay_periods"("companyId", "frequency", "start", "end");

-- CreateIndex
CREATE INDEX "pay_lines_employeeId_idx" ON "pay_lines"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "pay_lines_periodId_employeeId_key" ON "pay_lines"("periodId", "employeeId");

-- CreateIndex
CREATE INDEX "outbox_dispatchedAt_createdAt_idx" ON "outbox"("dispatchedAt", "createdAt");

-- CreateIndex
CREATE INDEX "audit_log_companyId_createdAt_idx" ON "audit_log"("companyId", "createdAt");

-- AddForeignKey
ALTER TABLE "org_company_settings" ADD CONSTRAINT "org_company_settings_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "org_companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_branches" ADD CONSTRAINT "org_branches_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "org_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_employees" ADD CONSTRAINT "org_employees_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "org_companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_employees" ADD CONSTRAINT "org_employees_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "org_branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "org_employees" ADD CONSTRAINT "org_employees_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "org_departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sch_schedule_days" ADD CONSTRAINT "sch_schedule_days_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "sch_schedules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_lines" ADD CONSTRAINT "pay_lines_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "pay_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;
