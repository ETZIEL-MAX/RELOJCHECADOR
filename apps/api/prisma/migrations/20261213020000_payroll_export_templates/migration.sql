CREATE TABLE "pay_export_templates" (
    "companyId" UUID NOT NULL,
    "target" "PayrollOutputMode" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "config" JSONB NOT NULL,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "pay_export_templates_pkey" PRIMARY KEY ("companyId", "target"),
    CONSTRAINT "pay_export_templates_target_check" CHECK ("target" IN ('CONTPAQI', 'NOI')),
    CONSTRAINT "pay_export_templates_company_fkey" FOREIGN KEY ("companyId") REFERENCES "org_companies"("id") ON DELETE CASCADE
);
