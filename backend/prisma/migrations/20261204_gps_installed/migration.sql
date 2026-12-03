-- Add GPS installation tracking to vehicles
ALTER TABLE "vehicles"
  ADD COLUMN IF NOT EXISTS "gpsInstalled"   BOOLEAN   NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "gpsConfirmedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "gpsConfirmedAt" TIMESTAMP(3);

-- Index for quick filtering of GPS-equipped vehicles
CREATE INDEX IF NOT EXISTS "vehicles_gpsInstalled_idx" ON "vehicles"("gpsInstalled");
