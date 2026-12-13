CREATE TABLE "auth_revoked_sessions" (
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "auth_revoked_sessions_pkey" PRIMARY KEY ("tokenHash")
);
CREATE INDEX "auth_revoked_sessions_expiresAt_idx" ON "auth_revoked_sessions"("expiresAt");
