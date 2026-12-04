-- Courier app: availability + last location, offers to the nearest courier, delivery code.
-- Only adds columns (with defaults or empty) and one new table: existing rows are untouched.

ALTER TABLE `Courier`
    ADD COLUMN `isOnline` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `lastLat` DOUBLE NULL,
    ADD COLUMN `lastLng` DOUBLE NULL,
    ADD COLUMN `lastSeenAt` DATETIME(3) NULL,
    ADD COLUMN `sessionVersion` INTEGER NOT NULL DEFAULT 0;

CREATE INDEX `Courier_isOnline_lastSeenAt_idx` ON `Courier`(`isOnline`, `lastSeenAt`);

ALTER TABLE `Order`
    ADD COLUMN `deliveryCode` VARCHAR(191) NULL,
    ADD COLUMN `deliveryCodeTries` INTEGER NOT NULL DEFAULT 0;

CREATE TABLE `CourierOffer` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `courierId` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'offered',
    `distanceKm` DOUBLE NULL,
    `offeredAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiresAt` DATETIME(3) NOT NULL,
    `respondedAt` DATETIME(3) NULL,

    INDEX `CourierOffer_orderId_status_idx`(`orderId`, `status`),
    INDEX `CourierOffer_courierId_status_idx`(`courierId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `CourierOffer` ADD CONSTRAINT `CourierOffer_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `Order`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `CourierOffer` ADD CONSTRAINT `CourierOffer_courierId_fkey` FOREIGN KEY (`courierId`) REFERENCES `Courier`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
