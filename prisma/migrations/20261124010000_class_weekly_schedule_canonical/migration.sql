-- R19 B138: isolated validation first.
-- No production execution without explicit approval.
-- Existing classes retain NULL; no speculative backfill.
ALTER TABLE `Class`
  ADD COLUMN `weeklyDay` VARCHAR(32) NULL,
  ADD COLUMN `weeklyTime` VARCHAR(16) NULL;
