-- Datos que pide la norma de control de asistencia (CURP, NSS, puesto, razón social, registro patronal).
ALTER TABLE "org_employees" ADD COLUMN "curp" TEXT;
ALTER TABLE "org_employees" ADD COLUMN "nss" TEXT;
ALTER TABLE "org_employees" ADD COLUMN "jobTitle" TEXT;
ALTER TABLE "org_companies" ADD COLUMN "legalName" TEXT;
ALTER TABLE "org_companies" ADD COLUMN "employerRegistration" TEXT;

-- Cadena de sellos de las checadas.
ALTER TABLE "att_punches" ADD COLUMN "chainSeq" INTEGER;
ALTER TABLE "att_punches" ADD COLUMN "chainHash" TEXT;
CREATE UNIQUE INDEX "att_punches_chainSeq_key" ON "att_punches"("chainSeq");

-- Nada se borra ni se manipula: la propia base rechaza cambiar o borrar lo que define una checada y la bitácora.
-- (Solo cambian el estado de revisión, la foto de revisión y la ubicación exacta que se purga por privacidad.)
-- La tabla integrity_override solo la llenan las pruebas automáticas; en operación está siempre vacía.
CREATE TABLE "integrity_override" ("id" INTEGER NOT NULL PRIMARY KEY);

CREATE TRIGGER "att_punches_no_delete" BEFORE DELETE ON "att_punches"
WHEN NOT EXISTS (SELECT 1 FROM "integrity_override")
BEGIN
  SELECT RAISE(ABORT, 'Las checadas no se pueden borrar');
END;

CREATE TRIGGER "att_punches_no_edit" BEFORE UPDATE OF "id", "companyId", "employeeId", "branchId", "type", "at", "offlineCapturedAt", "offlineId", "deviceId", "method" ON "att_punches"
WHEN NOT EXISTS (SELECT 1 FROM "integrity_override")
BEGIN
  SELECT RAISE(ABORT, 'Las checadas no se pueden modificar');
END;

CREATE TRIGGER "att_punches_seal_once" BEFORE UPDATE OF "chainSeq", "chainHash" ON "att_punches"
WHEN OLD."chainHash" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "integrity_override")
BEGIN
  SELECT RAISE(ABORT, 'El sello de una checada no se puede cambiar');
END;

CREATE TRIGGER "audit_log_no_update" BEFORE UPDATE ON "audit_log"
WHEN NOT EXISTS (SELECT 1 FROM "integrity_override")
BEGIN
  SELECT RAISE(ABORT, 'La bitácora no se puede modificar');
END;

CREATE TRIGGER "audit_log_no_delete" BEFORE DELETE ON "audit_log"
WHEN NOT EXISTS (SELECT 1 FROM "integrity_override")
BEGIN
  SELECT RAISE(ABORT, 'La bitácora no se puede borrar');
END;
