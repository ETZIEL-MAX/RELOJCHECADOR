-- CreateTable
CREATE TABLE "auth_access_keys" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "employeeId" TEXT,
    "branchId" TEXT,
    "label" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "boundDeviceId" TEXT,
    "boundAt" DATETIME,
    "deviceRecordId" TEXT,
    "revokedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "auth_access_keys_keyHash_key" ON "auth_access_keys"("keyHash");

-- CreateIndex
CREATE INDEX "auth_access_keys_companyId_idx" ON "auth_access_keys"("companyId");
