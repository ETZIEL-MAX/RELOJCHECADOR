-- No elimina datos: si existen IDs repetidos para una empresa, la migración falla y debe revisarse.
CREATE UNIQUE INDEX "att_punches_companyId_offlineId_key" ON "att_punches"("companyId", "offlineId");
