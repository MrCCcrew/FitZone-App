-- Cash on delivery with our own couriers (phase 1).
-- Only adds nullable columns and one new table: existing rows are untouched.

ALTER TABLE `Order`
    ADD COLUMN `customerLat` DOUBLE NULL,
    ADD COLUMN `customerLng` DOUBLE NULL,
    ADD COLUMN `staffConfirmedAt` DATETIME(3) NULL,
    ADD COLUMN `staffConfirmedByUserId` VARCHAR(191) NULL,
    ADD COLUMN `staffCallNote` TEXT NULL,
    ADD COLUMN `courierAssignedAt` DATETIME(3) NULL,
    ADD COLUMN `courierPickedUpAt` DATETIME(3) NULL;

ALTER TABLE `Supplier`
    ADD COLUMN `pickupLat` DOUBLE NULL,
    ADD COLUMN `pickupLng` DOUBLE NULL;

CREATE TABLE `Courier` (
    `id` VARCHAR(191) NOT NULL,
    `deliveryCompanyId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `phone` VARCHAR(191) NOT NULL,
    `nationalIdNumber` VARCHAR(191) NULL,
    `address` TEXT NULL,
    `vehicle` VARCHAR(191) NULL,
    `idFrontKey` VARCHAR(191) NULL,
    `idBackKey` VARCHAR(191) NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'pending',
    `declarationSignedAt` DATETIME(3) NULL,
    `declarationSignedByUserId` VARCHAR(191) NULL,
    `cashLimit` DECIMAL(18, 2) NOT NULL DEFAULT 2000,
    `notes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `Courier_deliveryCompanyId_key`(`deliveryCompanyId`),
    UNIQUE INDEX `Courier_phone_key`(`phone`),
    INDEX `Courier_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `Courier` ADD CONSTRAINT `Courier_deliveryCompanyId_fkey` FOREIGN KEY (`deliveryCompanyId`) REFERENCES `DeliveryCompany`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
