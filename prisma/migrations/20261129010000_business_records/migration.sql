-- Additive internal records only: existing equity and company rows are untouched.
CREATE TABLE "CompanyIdentifier" (
  "id" TEXT NOT NULL, "companyId" TEXT NOT NULL, "type" TEXT NOT NULL,
  "value" TEXT NOT NULL, "label" TEXT, "country" TEXT NOT NULL,
  "status" TEXT, "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CompanyIdentifier_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "CompanyOfficer" (
  "id" TEXT NOT NULL, "companyId" TEXT NOT NULL, "name" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'director', "appointedAt" TIMESTAMP(3), "resignedAt" TIMESTAMP(3),
  "residenceCountry" TEXT, "addressForService" TEXT, "email" TEXT, "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CompanyOfficer_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "CompanyObligation" (
  "id" TEXT NOT NULL, "companyId" TEXT NOT NULL, "kind" TEXT NOT NULL,
  "title" TEXT NOT NULL, "authority" TEXT, "dueAt" TIMESTAMP(3) NOT NULL, "period" TEXT,
  "status" TEXT NOT NULL DEFAULT 'open', "reference" TEXT, "notes" TEXT,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CompanyObligation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CompanyIdentifier_companyId_idx" ON "CompanyIdentifier"("companyId");
CREATE INDEX "CompanyOfficer_companyId_idx" ON "CompanyOfficer"("companyId");
CREATE INDEX "CompanyObligation_companyId_idx" ON "CompanyObligation"("companyId");
ALTER TABLE "CompanyIdentifier" ADD CONSTRAINT "CompanyIdentifier_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompanyOfficer" ADD CONSTRAINT "CompanyOfficer_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompanyObligation" ADD CONSTRAINT "CompanyObligation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
