-- Additive: self check-in / check-out punch fields on AttendanceRecord.
-- HR-marked rows keep these NULL; existing rows are untouched.
ALTER TABLE "AttendanceRecord"
  ADD COLUMN "checkInAt" TIMESTAMP(3),
  ADD COLUMN "checkOutAt" TIMESTAMP(3),
  ADD COLUMN "lunchMinutes" INTEGER,
  ADD COLUMN "breakMinutes" INTEGER,
  ADD COLUMN "workedMinutes" INTEGER,
  ADD COLUMN "source" TEXT;

CREATE INDEX "AttendanceRecord_employeeId_date_idx" ON "AttendanceRecord"("employeeId", "date");
