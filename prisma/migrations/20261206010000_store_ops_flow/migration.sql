-- Store operations follow-up: office alerts, courier timing, refunds of cancelled paid orders,
-- and courier pickup of returns. Only new empty columns and one new table; existing rows unchanged.
ALTER TABLE `Order` ADD COLUMN `courierStallAlertedAt` DATETIME(3) NULL,
    ADD COLUMN `courierLateAlertedAt` DATETIME(3) NULL,
    ADD COLUMN `goodsBackAt` DATETIME(3) NULL,
    ADD COLUMN `refundStatus` VARCHAR(20) NULL,
    ADD COLUMN `refundMethod` VARCHAR(20) NULL,
    ADD COLUMN `refundAmount` DECIMAL(18, 2) NULL,
    ADD COLUMN `refundedAt` DATETIME(3) NULL,
    ADD COLUMN `refundReference` VARCHAR(100) NULL;

ALTER TABLE `ReturnRequest` ADD COLUMN `pickupBy` VARCHAR(20) NULL,
    ADD COLUMN `pickupCompanyId` VARCHAR(191) NULL,
    ADD COLUMN `pickupAssignedAt` DATETIME(3) NULL,
    ADD COLUMN `pickedFromCustomerAt` DATETIME(3) NULL,
    ADD COLUMN `pickupFee` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    ADD COLUMN `refundReference` VARCHAR(100) NULL;

CREATE TABLE `StaffAlert` (
    `id` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(40) NOT NULL,
    `features` VARCHAR(120) NOT NULL,
    `severity` VARCHAR(10) NOT NULL DEFAULT 'warn',
    `title` VARCHAR(200) NOT NULL,
    `body` TEXT NULL,
    `orderId` VARCHAR(191) NULL,
    `returnId` VARCHAR(191) NULL,
    `dedupeKey` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `resolvedAt` DATETIME(3) NULL,
    `resolvedById` VARCHAR(191) NULL,

    UNIQUE INDEX `StaffAlert_dedupeKey_key`(`dedupeKey`),
    INDEX `StaffAlert_resolvedAt_createdAt_idx`(`resolvedAt`, `createdAt`),
    INDEX `StaffAlert_orderId_idx`(`orderId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
