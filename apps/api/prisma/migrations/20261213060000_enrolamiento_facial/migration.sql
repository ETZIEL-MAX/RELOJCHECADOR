CREATE TABLE "att_face_profiles" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "model" TEXT NOT NULL,
    "sealed" BYTEA NOT NULL,
    "referencePhoto" BYTEA NOT NULL,
    "noticeVersion" TEXT NOT NULL,
    "enrolledAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enrolledBy" UUID NOT NULL,
    CONSTRAINT "att_face_profiles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "att_face_profiles_employeeId_key" ON "att_face_profiles"("employeeId");
CREATE INDEX "att_face_profiles_companyId_idx" ON "att_face_profiles"("companyId");

CREATE TABLE "att_face_challenges" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "subject" TEXT NOT NULL,
    "turn" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "att_face_challenges_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "att_face_challenges_turn_check" CHECK ("turn" IN ('LEFT', 'RIGHT'))
);
CREATE INDEX "att_face_challenges_expiresAt_idx" ON "att_face_challenges"("expiresAt");
CREATE INDEX "att_face_challenges_companyId_employeeId_subject_idx" ON "att_face_challenges"("companyId", "employeeId", "subject");
