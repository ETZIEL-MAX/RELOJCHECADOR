-- Solicitudes de corrección de checada (plazo de 15 días) e incidencias de uno o varios días.
CREATE TABLE "att_corrections" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "at" DATETIME NOT NULL,
    "type" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" DATETIME,
    "decidedBy" TEXT,
    "decisionNote" TEXT,
    "punchId" TEXT
);
CREATE INDEX "att_corrections_companyId_status_createdAt_idx" ON "att_corrections"("companyId", "status", "createdAt");
CREATE INDEX "att_corrections_employeeId_createdAt_idx" ON "att_corrections"("employeeId", "createdAt");

CREATE TABLE "att_leaves" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "start" TEXT NOT NULL,
    "end" TEXT NOT NULL,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "requestedBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" DATETIME,
    "decidedBy" TEXT,
    "decisionNote" TEXT
);
CREATE INDEX "att_leaves_companyId_start_idx" ON "att_leaves"("companyId", "start");
CREATE INDEX "att_leaves_employeeId_start_idx" ON "att_leaves"("employeeId", "start");
