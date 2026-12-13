BEGIN;

-- AlterTable: foto temporal cifrada (AES-256-GCM) solo mientras una checada está en REVIEW
ALTER TABLE "att_punches" ADD COLUMN "reviewPhoto" BLOB;

-- RedefineTable: permitir reto facial de dispositivo en modo 1:N (sin número de empleado previo)
DROP TABLE "att_face_challenges";
CREATE TABLE "att_face_challenges" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT,
    "profileId" TEXT,
    "subject" TEXT NOT NULL,
    "turn" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL
);
CREATE INDEX "att_face_challenges_expiresAt_idx" ON "att_face_challenges"("expiresAt");
CREATE INDEX "att_face_challenges_companyId_employeeId_subject_idx" ON "att_face_challenges"("companyId", "employeeId", "subject");

-- CreateTable: consentimiento expreso LFPDPPP (geolocalización y biometría)
CREATE TABLE "att_privacy_consents" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "noticeVersion" TEXT NOT NULL,
    "acceptedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip" TEXT
);
CREATE INDEX "att_privacy_consents_companyId_employeeId_idx" ON "att_privacy_consents"("companyId", "employeeId");
CREATE UNIQUE INDEX "att_privacy_consents_companyId_employeeId_purpose_key" ON "att_privacy_consents"("companyId", "employeeId", "purpose");

COMMIT;
