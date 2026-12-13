CREATE TABLE "auth_user_mfa" (
    "userId" UUID NOT NULL,
    "sealedSecret" TEXT NOT NULL,
    "lastStep" INTEGER NOT NULL,
    "recoveryHashes" TEXT[] NOT NULL,
    "enrolledAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "auth_user_mfa_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "auth_user_mfa_userId_fkey" FOREIGN KEY ("userId") REFERENCES "auth_users"("id") ON DELETE CASCADE
);

CREATE TABLE "auth_mfa_attempt_windows" (
    "userId" UUID NOT NULL,
    "endsAt" TIMESTAMPTZ NOT NULL,
    "count" INTEGER NOT NULL,
    CONSTRAINT "auth_mfa_attempt_windows_pkey" PRIMARY KEY ("userId", "endsAt")
);
CREATE INDEX "auth_mfa_attempt_windows_endsAt_idx" ON "auth_mfa_attempt_windows"("endsAt");
