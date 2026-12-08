-- Packages in a program with ordered levels. Existing packages unchanged (all NULL).
ALTER TABLE `Membership`
  ADD COLUMN `programKey` VARCHAR(60) NULL,
  ADD COLUMN `programLevelFrom` INTEGER NULL,
  ADD COLUMN `programLevelTo` INTEGER NULL;
CREATE INDEX `Membership_programKey_idx` ON `Membership`(`programKey`);
