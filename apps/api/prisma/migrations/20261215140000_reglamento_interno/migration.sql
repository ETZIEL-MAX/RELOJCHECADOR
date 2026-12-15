-- CreateTable
CREATE TABLE "att_company_rules" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "text" TEXT NOT NULL,
    "pdf" BLOB,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "att_rules_acceptances" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "acceptedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip" TEXT
);

-- CreateIndex
CREATE UNIQUE INDEX "att_company_rules_companyId_key" ON "att_company_rules"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "att_rules_acceptances_companyId_employeeId_key" ON "att_rules_acceptances"("companyId", "employeeId");

-- CreateIndex
CREATE INDEX "att_rules_acceptances_companyId_idx" ON "att_rules_acceptances"("companyId");
