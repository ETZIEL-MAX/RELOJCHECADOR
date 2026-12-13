BEGIN;

-- CreateTable
CREATE TABLE "auth_users" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "credentialVersion" INTEGER NOT NULL DEFAULT 0,
    "temporaryPasswordExpiresAt" DATETIME,
    "role" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "auth_devices" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "locationMode" TEXT NOT NULL DEFAULT 'FIXED',
    "branchId" TEXT,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastSeenAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "auth_user_mfa" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "sealedSecret" TEXT NOT NULL,
    "lastStep" INTEGER NOT NULL,
    "recoveryHashes" TEXT NOT NULL,
    "enrolledAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "auth_user_mfa_userId_fkey" FOREIGN KEY ("userId") REFERENCES "auth_users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "auth_mfa_attempt_windows" (
    "userId" TEXT NOT NULL,
    "endsAt" DATETIME NOT NULL,
    "count" INTEGER NOT NULL,

    PRIMARY KEY ("userId", "endsAt")
);

-- CreateTable
CREATE TABLE "auth_revoked_sessions" (
    "tokenHash" TEXT NOT NULL PRIMARY KEY,
    "expiresAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "org_companies" (
    "instanceSlot" INTEGER NOT NULL DEFAULT 1 CHECK ("instanceSlot" = 1),
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "rfc" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'America/Mexico_City',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "org_company_settings" (
    "companyId" TEXT NOT NULL PRIMARY KEY,
    "defaultPayFrequency" TEXT NOT NULL DEFAULT 'WEEKLY',
    "weekStartsOn" INTEGER NOT NULL DEFAULT 1,
    "payrollOutputMode" TEXT NOT NULL DEFAULT 'INTERNAL',
    "state" TEXT,
    "optionalModules" JSONB NOT NULL DEFAULT '{}',
    CONSTRAINT "org_company_settings_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "org_companies" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "org_client_sites" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lat" DECIMAL,
    "lng" DECIMAL,
    "radiusMeters" INTEGER NOT NULL DEFAULT 150,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "org_branches" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lat" DECIMAL NOT NULL,
    "lng" DECIMAL NOT NULL,
    "radiusMeters" INTEGER NOT NULL DEFAULT 100,
    "maxAccuracyMeters" INTEGER NOT NULL DEFAULT 100,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "org_branches_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "org_companies" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "org_departments" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "org_employees" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "departmentId" TEXT,
    "workMode" TEXT NOT NULL DEFAULT 'FIXED_BRANCH',
    "allowedBranchIds" JSONB NOT NULL DEFAULT '[]',
    "number" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "dailySalary" DECIMAL NOT NULL,
    "payFrequency" TEXT,
    "scheduleId" TEXT,
    "hiredAt" DATETIME,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "org_employees_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "org_companies" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "org_employees_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "org_branches" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "org_employees_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "org_departments" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "sch_schedules" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "sch_schedule_days" (
    "scheduleId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "inTime" TEXT,
    "outTime" TEXT,
    "breakMin" INTEGER NOT NULL DEFAULT 0,
    "flexWindowMin" INTEGER NOT NULL DEFAULT 0,
    "minWorkMin" INTEGER,
    "isRestDay" BOOLEAN NOT NULL DEFAULT false,

    PRIMARY KEY ("scheduleId", "weekday"),
    CONSTRAINT "sch_schedule_days_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "sch_schedules" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "sch_holidays" (
    "companyId" TEXT NOT NULL,
    "date" DATETIME NOT NULL,
    "name" TEXT NOT NULL,

    PRIMARY KEY ("companyId", "date")
);

-- CreateTable
CREATE TABLE "att_face_profiles" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "employeeId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "sealed" BLOB NOT NULL,
    "referencePhoto" BLOB NOT NULL,
    "noticeVersion" TEXT NOT NULL,
    "enrolledAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enrolledBy" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "att_face_challenges" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "turn" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "att_punches" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "clientSiteId" TEXT,
    "note" TEXT,
    "offlineCapturedAt" DATETIME,
    "offlineId" TEXT,
    "type" TEXT NOT NULL,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lat" DECIMAL,
    "lng" DECIMAL,
    "accuracy" REAL,
    "distanceM" REAL,
    "faceScore" REAL,
    "livenessScore" REAL,
    "photoUrl" TEXT,
    "deviceId" TEXT,
    "status" TEXT NOT NULL,
    "reason" TEXT
);

-- CreateTable
CREATE TABLE "inc_incidents" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "date" DATETIME NOT NULL,
    "kind" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL DEFAULT 0,
    "justified" BOOLEAN NOT NULL DEFAULT false,
    "justificationNote" TEXT,
    "approvedBy" TEXT,
    "reviewedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "pay_rule_sets" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "departmentId" TEXT,
    "version" INTEGER NOT NULL,
    "toleranceMin" INTEGER NOT NULL DEFAULT 10,
    "lateFromMin" INTEGER NOT NULL DEFAULT 11,
    "severeLateMin" INTEGER NOT NULL DEFAULT 30,
    "latesPerAbsence" INTEGER NOT NULL DEFAULT 3,
    "absenceDeductsSeventhDay" BOOLEAN NOT NULL DEFAULT true,
    "missingPunchIsAbsence" BOOLEAN NOT NULL DEFAULT false,
    "earlyLeaveMode" TEXT NOT NULL DEFAULT 'PROPORTIONAL',
    "requireBreakPunches" BOOLEAN NOT NULL DEFAULT false,
    "breakToleranceMin" INTEGER NOT NULL DEFAULT 10,
    "breakExceededMode" TEXT NOT NULL DEFAULT 'INCIDENT_ONLY',
    "overtimeDoubleHours" REAL NOT NULL DEFAULT 9,
    "holidayMultiplier" REAL NOT NULL DEFAULT 3,
    "validFrom" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "pay_periods" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "frequency" TEXT NOT NULL,
    "start" DATETIME NOT NULL,
    "end" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "ruleSetVersion" INTEGER NOT NULL,
    "closedAt" DATETIME,
    "snapshot" JSONB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "pay_lines" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "periodId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "dailySalary" DECIMAL NOT NULL,
    "paidDays" REAL NOT NULL,
    "absences" INTEGER NOT NULL,
    "lates" INTEGER NOT NULL,
    "absencesFromLates" INTEGER NOT NULL,
    "absenceDeduction" DECIMAL NOT NULL,
    "earlyLeaveMinutes" INTEGER NOT NULL,
    "earlyLeaveDeduction" DECIMAL NOT NULL,
    "breakExceededMinutes" INTEGER NOT NULL DEFAULT 0,
    "breakDeduction" DECIMAL NOT NULL DEFAULT 0,
    "overtimeDoubleHours" REAL NOT NULL,
    "overtimeTripleHours" REAL NOT NULL,
    "overtimePay" DECIMAL NOT NULL,
    "holidayWorkedDays" INTEGER NOT NULL,
    "holidayExtraPay" DECIMAL NOT NULL,
    "netVariablePay" DECIMAL NOT NULL,
    CONSTRAINT "pay_lines_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "pay_periods" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "pay_accounting_layouts" (
    "companyId" TEXT NOT NULL PRIMARY KEY,
    "version" INTEGER NOT NULL DEFAULT 1,
    "config" JSONB NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "pay_accounting_layouts_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "org_companies" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "pay_bank_layouts" (
    "companyId" TEXT NOT NULL PRIMARY KEY,
    "version" INTEGER NOT NULL DEFAULT 1,
    "config" JSONB NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "pay_bank_layouts_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "org_companies" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "pay_tax_tables" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "validFrom" DATETIME NOT NULL,
    "validTo" DATETIME NOT NULL,
    "config" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pay_tax_tables_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "org_companies" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "pay_export_templates" (
    "companyId" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "config" JSONB NOT NULL,
    "updatedAt" DATETIME NOT NULL,

    PRIMARY KEY ("companyId", "target"),
    CONSTRAINT "pay_export_templates_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "org_companies" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "outbox" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "type" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatchedAt" DATETIME,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "companyId" TEXT,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "data" JSONB,
    "ip" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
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
CREATE INDEX "auth_mfa_attempt_windows_endsAt_idx" ON "auth_mfa_attempt_windows"("endsAt");

-- CreateIndex
CREATE INDEX "auth_revoked_sessions_expiresAt_idx" ON "auth_revoked_sessions"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "org_companies_instanceSlot_key" ON "org_companies"("instanceSlot");

-- CreateIndex
CREATE UNIQUE INDEX "org_companies_rfc_key" ON "org_companies"("rfc");

-- CreateIndex
CREATE INDEX "org_client_sites_companyId_idx" ON "org_client_sites"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "org_client_sites_companyId_name_key" ON "org_client_sites"("companyId", "name");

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
CREATE UNIQUE INDEX "att_face_profiles_employeeId_key" ON "att_face_profiles"("employeeId");

-- CreateIndex
CREATE INDEX "att_face_profiles_companyId_idx" ON "att_face_profiles"("companyId");

-- CreateIndex
CREATE INDEX "att_face_challenges_expiresAt_idx" ON "att_face_challenges"("expiresAt");

-- CreateIndex
CREATE INDEX "att_face_challenges_companyId_employeeId_subject_idx" ON "att_face_challenges"("companyId", "employeeId", "subject");

-- CreateIndex
CREATE INDEX "att_punches_companyId_at_idx" ON "att_punches"("companyId", "at");

-- CreateIndex
CREATE INDEX "att_punches_employeeId_at_idx" ON "att_punches"("employeeId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "att_punches_companyId_employeeId_offlineId_key" ON "att_punches"("companyId", "employeeId", "offlineId");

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
CREATE INDEX "pay_tax_tables_companyId_validFrom_validTo_idx" ON "pay_tax_tables"("companyId", "validFrom", "validTo");

-- CreateIndex
CREATE UNIQUE INDEX "pay_tax_tables_companyId_version_key" ON "pay_tax_tables"("companyId", "version");

-- CreateIndex
CREATE INDEX "outbox_dispatchedAt_createdAt_idx" ON "outbox"("dispatchedAt", "createdAt");

-- CreateIndex
CREATE INDEX "audit_log_companyId_createdAt_idx" ON "audit_log"("companyId", "createdAt");

COMMIT;
