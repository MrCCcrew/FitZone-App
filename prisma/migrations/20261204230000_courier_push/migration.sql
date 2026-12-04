-- Courier Android app: Firebase token for new-order notifications. Empty columns only.
ALTER TABLE `Courier`
    ADD COLUMN `pushToken` TEXT NULL,
    ADD COLUMN `pushTokenAt` DATETIME(3) NULL;
