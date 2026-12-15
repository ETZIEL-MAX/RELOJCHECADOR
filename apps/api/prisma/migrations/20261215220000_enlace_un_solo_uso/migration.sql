-- Enlace de acceso de un solo uso: vence si nadie lo usa.
ALTER TABLE "auth_access_keys" ADD COLUMN "expiresAt" DATETIME;
ALTER TABLE "auth_access_keys" ADD COLUMN "pinHash" TEXT;
ALTER TABLE "auth_access_keys" ADD COLUMN "pinFailures" INTEGER NOT NULL DEFAULT 0;
