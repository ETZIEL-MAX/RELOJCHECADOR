CREATE TABLE "pay_tax_tables" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "validFrom" DATE NOT NULL,
    "validTo" DATE NOT NULL,
    "config" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pay_tax_tables_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pay_tax_tables_validity_check" CHECK ("validFrom" <= "validTo"),
    CONSTRAINT "pay_tax_tables_company_fkey" FOREIGN KEY ("companyId") REFERENCES "org_companies"("id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "pay_tax_tables_companyId_version_key" ON "pay_tax_tables"("companyId", "version");
CREATE INDEX "pay_tax_tables_companyId_validFrom_validTo_idx" ON "pay_tax_tables"("companyId", "validFrom", "validTo");
