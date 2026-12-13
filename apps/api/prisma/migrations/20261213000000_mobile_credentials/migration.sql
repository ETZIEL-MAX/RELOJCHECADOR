ALTER TABLE "auth_users"
  ADD COLUMN "credentialVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "temporaryPasswordExpiresAt" TIMESTAMPTZ;
