-- Custom plans: optional fixed month choices and birth-year pricing. Existing plans unchanged.
ALTER TABLE `Membership`
  ADD COLUMN `customTiers` TEXT NULL,
  ADD COLUMN `priceMode` VARCHAR(20) NOT NULL DEFAULT 'fixed',
  ADD COLUMN `birthYearDivisor` INTEGER NULL;
