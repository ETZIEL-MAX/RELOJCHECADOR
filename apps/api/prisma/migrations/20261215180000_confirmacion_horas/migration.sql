-- CreateTable
CREATE TABLE "att_hours_statements" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "start" TEXT NOT NULL,
    "end" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshotHash" TEXT NOT NULL,
    "publishedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedBy" TEXT NOT NULL,
    "agreedAt" DATETIME,
    "agreedFaceScore" REAL,
    "agreedIp" TEXT
);

-- CreateIndex
CREATE UNIQUE INDEX "att_hours_statements_companyId_employeeId_start_end_key" ON "att_hours_statements"("companyId", "employeeId", "start", "end");

-- CreateIndex
CREATE INDEX "att_hours_statements_companyId_start_idx" ON "att_hours_statements"("companyId", "start");
