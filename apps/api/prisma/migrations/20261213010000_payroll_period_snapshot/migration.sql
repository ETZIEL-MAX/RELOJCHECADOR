ALTER TABLE "inc_incidents" ADD COLUMN "reviewedAt" TIMESTAMPTZ;
ALTER TABLE "pay_periods" ADD COLUMN "snapshot" JSONB;
