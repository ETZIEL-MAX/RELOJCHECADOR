ALTER TABLE "att_punches" ADD COLUMN "offlineId" UUID;
CREATE UNIQUE INDEX "att_punches_companyId_employeeId_offlineId_key"
    ON "att_punches"("companyId", "employeeId", "offlineId");
