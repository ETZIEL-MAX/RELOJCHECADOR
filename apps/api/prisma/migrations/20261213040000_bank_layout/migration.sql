CREATE TABLE "pay_bank_layouts" (
    "companyId" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "config" JSONB NOT NULL,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "pay_bank_layouts_pkey" PRIMARY KEY ("companyId"),
    CONSTRAINT "pay_bank_layouts_company_fkey" FOREIGN KEY ("companyId") REFERENCES "org_companies"("id") ON DELETE CASCADE
);
