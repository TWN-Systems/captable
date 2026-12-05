ALTER TABLE "CompanyOfficer"
  ADD COLUMN "designation" TEXT,
  ADD COLUMN "consentStatus" TEXT NOT NULL DEFAULT 'not_recorded',
  ADD COLUMN "consentReference" TEXT,
  ADD COLUMN "directorIdConfirmed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "appointingDirectorId" TEXT;
ALTER TABLE "CompanyOfficer" ADD CONSTRAINT "CompanyOfficer_appointingDirectorId_fkey"
  FOREIGN KEY ("appointingDirectorId") REFERENCES "CompanyOfficer"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;
CREATE INDEX "CompanyOfficer_appointingDirectorId_idx" ON "CompanyOfficer"("appointingDirectorId");
