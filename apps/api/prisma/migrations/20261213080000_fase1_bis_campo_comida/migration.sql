-- Fase 1 bis: dispositivos fijos/móviles, vendedores en campo, visitas a clientes y control de comida

CREATE TYPE "DeviceLocationMode" AS ENUM ('FIXED', 'MOBILE');
CREATE TYPE "WorkMode" AS ENUM ('FIXED_BRANCH', 'MULTI_BRANCH', 'FIELD_SALES');

ALTER TYPE "PunchType" ADD VALUE 'VISIT_IN';
ALTER TYPE "PunchType" ADD VALUE 'VISIT_OUT';

ALTER TYPE "IncidentKind" ADD VALUE 'BREAK_EXCEEDED';
ALTER TYPE "IncidentKind" ADD VALUE 'MISSING_BREAK_PUNCH';

ALTER TABLE "auth_devices"
  ADD COLUMN "locationMode" "DeviceLocationMode" NOT NULL DEFAULT 'FIXED',
  ALTER COLUMN "branchId" DROP NOT NULL;

ALTER TABLE "org_company_settings"
  ADD COLUMN "optionalModules" JSONB NOT NULL DEFAULT '{}';

CREATE TABLE "org_client_sites" (
  "id" UUID NOT NULL,
  "companyId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "lat" DECIMAL(9,6),
  "lng" DECIMAL(9,6),
  "radiusMeters" INTEGER NOT NULL DEFAULT 150,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL,

  CONSTRAINT "org_client_sites_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "org_client_sites_companyId_name_key" ON "org_client_sites"("companyId", "name");
CREATE INDEX "org_client_sites_companyId_idx" ON "org_client_sites"("companyId");

ALTER TABLE "org_employees"
  ADD COLUMN "workMode" "WorkMode" NOT NULL DEFAULT 'FIXED_BRANCH',
  ADD COLUMN "allowedBranchIds" UUID[] NOT NULL DEFAULT ARRAY[]::UUID[];

ALTER TABLE "sch_schedule_days"
  ADD COLUMN "flexWindowMin" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "minWorkMin" INTEGER;

ALTER TABLE "att_punches"
  ADD COLUMN "clientSiteId" UUID,
  ADD COLUMN "note" TEXT,
  ADD COLUMN "offlineCapturedAt" TIMESTAMPTZ,
  ALTER COLUMN "distanceM" DROP NOT NULL;

ALTER TABLE "pay_rule_sets"
  ADD COLUMN "requireBreakPunches" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "breakToleranceMin" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN "breakExceededMode" "EarlyLeaveMode" NOT NULL DEFAULT 'INCIDENT_ONLY';

ALTER TABLE "pay_lines"
  ADD COLUMN "breakExceededMinutes" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "breakDeduction" DECIMAL(12,2) NOT NULL DEFAULT 0;
