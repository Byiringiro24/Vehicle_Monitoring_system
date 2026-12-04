-- CreateEnum: MotoDriverContractType
DO $$ BEGIN
    CREATE TYPE "MotoDriverContractType" AS ENUM ('VERSEMENT', 'SALARY');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateEnum: VersementFrequency
DO $$ BEGIN
    CREATE TYPE "VersementFrequency" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AlterTable: add contract type columns to moto_drivers
ALTER TABLE "moto_drivers"
  ADD COLUMN IF NOT EXISTS "contractType"       "MotoDriverContractType" NOT NULL DEFAULT 'VERSEMENT',
  ADD COLUMN IF NOT EXISTS "versementFrequency" "VersementFrequency"     NOT NULL DEFAULT 'DAILY',
  ADD COLUMN IF NOT EXISTS "salaryAmount"       DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "salaryPayDay"       INTEGER;
