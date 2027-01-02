-- Self attendance geofence: record where the employee was when they punched in / out.
-- Additive only: nullable columns, existing attendance rows are untouched.

ALTER TABLE "AttendanceRecord" ADD COLUMN IF NOT EXISTS "checkInLat" DOUBLE PRECISION;
ALTER TABLE "AttendanceRecord" ADD COLUMN IF NOT EXISTS "checkInLng" DOUBLE PRECISION;
ALTER TABLE "AttendanceRecord" ADD COLUMN IF NOT EXISTS "checkInAccuracyM" DOUBLE PRECISION;
ALTER TABLE "AttendanceRecord" ADD COLUMN IF NOT EXISTS "checkInDistanceM" DOUBLE PRECISION;
ALTER TABLE "AttendanceRecord" ADD COLUMN IF NOT EXISTS "checkOutLat" DOUBLE PRECISION;
ALTER TABLE "AttendanceRecord" ADD COLUMN IF NOT EXISTS "checkOutLng" DOUBLE PRECISION;
ALTER TABLE "AttendanceRecord" ADD COLUMN IF NOT EXISTS "checkOutAccuracyM" DOUBLE PRECISION;
ALTER TABLE "AttendanceRecord" ADD COLUMN IF NOT EXISTS "checkOutDistanceM" DOUBLE PRECISION;
