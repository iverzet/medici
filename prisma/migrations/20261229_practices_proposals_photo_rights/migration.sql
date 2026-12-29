-- Migrare aditivă 2026-12-29: Practică/PracticeService/Proposal, județ,
-- link programare, credit+drepturi foto, preț cu sursă+dată, sursă per câmp.
-- Nimic șters, nicio coloană existentă modificată distructiv.
-- Fotografiile existente rămân cu drepturi UNCONFIRMED și nu se mai afișează
-- până la credit complet + drepturi clare (regula: fără drepturi = fără foto).

DO $$ BEGIN
  CREATE TYPE "ProposalStatus" AS ENUM ('TO_VERIFY', 'VALIDATED', 'NEEDS_APPROVAL', 'PUBLISHED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE "PhotoRightsStatus" AS ENUM ('UNCONFIRMED', 'FREE_LICENSE', 'WRITTEN_PERMISSION', 'OWN', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  CREATE TYPE "PracticeStatus" AS ENUM ('ACTIVE', 'INACTIVE');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "Provider" ADD COLUMN IF NOT EXISTS "title" TEXT;
ALTER TABLE "Provider" ADD COLUMN IF NOT EXISTS "officialSpecialty" TEXT;
ALTER TABLE "Provider" ADD COLUMN IF NOT EXISTS "photoCredit" TEXT;
ALTER TABLE "Provider" ADD COLUMN IF NOT EXISTS "photoLicense" TEXT;
ALTER TABLE "Provider" ADD COLUMN IF NOT EXISTS "photoSourceUrl" TEXT;
ALTER TABLE "Provider" ADD COLUMN IF NOT EXISTS "photoRightsStatus" "PhotoRightsStatus" NOT NULL DEFAULT 'UNCONFIRMED';

ALTER TABLE "Location" ADD COLUMN IF NOT EXISTS "clinicId" TEXT;
ALTER TABLE "Location" ADD COLUMN IF NOT EXISTS "county" TEXT;
ALTER TABLE "Location" ADD COLUMN IF NOT EXISTS "bookingUrl" TEXT;
ALTER TABLE "Location" ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "ProviderService" ADD COLUMN IF NOT EXISTS "priceSourceUrl" TEXT;
ALTER TABLE "ProviderService" ADD COLUMN IF NOT EXISTS "priceVerifiedAt" TIMESTAMP(3);

-- AuditLog există în schema Prisma, dar nicio migrare anterioară nu i-a creat
-- tabelul; fără CREATE, ALTER-ul de mai jos ar eșua pe o bază fără tabel.
CREATE TABLE IF NOT EXISTS "AuditLog" (
  "id" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "targetId" TEXT,
  "targetType" TEXT,
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "payload" JSONB;

CREATE TABLE IF NOT EXISTS "Practice" (
  "id" TEXT NOT NULL,
  "doctorId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "clinicId" TEXT,
  "bookingUrl" TEXT,
  "phoneOverride" TEXT,
  "schedule" JSONB NOT NULL DEFAULT '{}',
  "status" "PracticeStatus" NOT NULL DEFAULT 'ACTIVE',
  "sourceUrl" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Practice_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "PracticeService" (
  "practiceId" TEXT NOT NULL,
  "serviceId" TEXT NOT NULL,
  "duration" INTEGER,
  "price" DECIMAL(10,2),
  "minPrice" DECIMAL(10,2),
  "maxPrice" DECIMAL(10,2),
  "currency" TEXT NOT NULL DEFAULT 'RON',
  "priceSourceUrl" TEXT,
  "priceVerifiedAt" TIMESTAMP(3),
  "sourceUrl" TEXT,
  CONSTRAINT "PracticeService_pkey" PRIMARY KEY ("practiceId", "serviceId")
);

CREATE TABLE IF NOT EXISTS "Proposal" (
  "id" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "site" TEXT NOT NULL DEFAULT 'proctologi.ro',
  "recordKey" TEXT NOT NULL,
  "field" TEXT NOT NULL,
  "proposedValue" TEXT,
  "previousValue" TEXT,
  "sourceUrl" TEXT,
  "verifiedAt" TIMESTAMP(3),
  "status" "ProposalStatus" NOT NULL DEFAULT 'TO_VERIFY',
  "reason" TEXT,
  "history" JSONB NOT NULL DEFAULT '[]',
  "providerId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Proposal_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Practice_doctorId_locationId_key" ON "Practice"("doctorId", "locationId");
CREATE INDEX IF NOT EXISTS "Practice_locationId_idx" ON "Practice"("locationId");
CREATE INDEX IF NOT EXISTS "Practice_clinicId_idx" ON "Practice"("clinicId");
CREATE INDEX IF NOT EXISTS "Practice_status_idx" ON "Practice"("status");
CREATE INDEX IF NOT EXISTS "PracticeService_serviceId_idx" ON "PracticeService"("serviceId");
CREATE UNIQUE INDEX IF NOT EXISTS "Proposal_batchId_recordKey_field_key" ON "Proposal"("batchId", "recordKey", "field");
CREATE INDEX IF NOT EXISTS "Proposal_batchId_status_idx" ON "Proposal"("batchId", "status");
CREATE INDEX IF NOT EXISTS "Proposal_recordKey_idx" ON "Proposal"("recordKey");
CREATE INDEX IF NOT EXISTS "Proposal_providerId_idx" ON "Proposal"("providerId");
CREATE INDEX IF NOT EXISTS "Location_county_idx" ON "Location"("county");
CREATE INDEX IF NOT EXISTS "Location_city_county_idx" ON "Location"("city", "county");
CREATE INDEX IF NOT EXISTS "Location_clinicId_idx" ON "Location"("clinicId");

DO $$ BEGIN
  ALTER TABLE "Location" ADD CONSTRAINT "Location_clinicId_fkey"
    FOREIGN KEY ("clinicId") REFERENCES "Provider"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Practice" ADD CONSTRAINT "Practice_doctorId_fkey"
    FOREIGN KEY ("doctorId") REFERENCES "Provider"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Practice" ADD CONSTRAINT "Practice_locationId_fkey"
    FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Practice" ADD CONSTRAINT "Practice_clinicId_fkey"
    FOREIGN KEY ("clinicId") REFERENCES "Provider"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "PracticeService" ADD CONSTRAINT "PracticeService_practiceId_fkey"
    FOREIGN KEY ("practiceId") REFERENCES "Practice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "PracticeService" ADD CONSTRAINT "PracticeService_serviceId_fkey"
    FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$ BEGIN
  ALTER TABLE "Proposal" ADD CONSTRAINT "Proposal_providerId_fkey"
    FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Backfill fără pierdere: o Practică pentru fiecare medic + locație existentă.
INSERT INTO "Practice" ("id", "doctorId", "locationId", "bookingUrl", "sourceUrl", "verifiedAt", "createdAt", "updatedAt")
SELECT 'practice_' || md5(p."id" || ':' || l."id"), p."id", l."id", l."bookingUrl", p."sourceUrl", p."verifiedAt", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Provider" p
JOIN "Location" l ON l."providerId" = p."id"
WHERE p."kind" = 'DOCTOR'
ON CONFLICT ("doctorId", "locationId") DO NOTHING;

-- Serviciile/prețurile existente ale medicului se copiază pe practicile lui.
INSERT INTO "PracticeService" ("practiceId", "serviceId", "duration", "minPrice", "maxPrice", "currency", "priceSourceUrl", "priceVerifiedAt")
SELECT pr."id", ps."serviceId", ps."duration", ps."minPrice", ps."maxPrice", ps."currency", ps."priceSourceUrl", ps."priceVerifiedAt"
FROM "ProviderService" ps
JOIN "Practice" pr ON pr."doctorId" = ps."providerId"
ON CONFLICT ("practiceId", "serviceId") DO NOTHING;
