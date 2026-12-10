-- A shop can change a product it already has on sale; the change waits for the admin's approval.
ALTER TABLE `Product` ADD COLUMN `pendingEdit` TEXT NULL,
    ADD COLUMN `pendingEditAt` DATETIME(3) NULL,
    ADD COLUMN `pendingEditNote` TEXT NULL;

CREATE INDEX `Product_pendingEditAt_idx` ON `Product`(`pendingEditAt`);
