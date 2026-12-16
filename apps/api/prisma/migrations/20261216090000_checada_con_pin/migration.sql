-- Checada con PIN (el número de empleado) para quien no quiere usar su cara.
ALTER TABLE "org_employees" ADD COLUMN "pinEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "att_punches" ADD COLUMN "method" TEXT NOT NULL DEFAULT 'FACE';
