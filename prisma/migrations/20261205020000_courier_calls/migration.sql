-- Courier app: voice calls from the office. New empty table only.
CREATE TABLE `CourierCall` (
    `id` VARCHAR(191) NOT NULL,
    `courierId` VARCHAR(191) NOT NULL,
    `adminUserId` VARCHAR(191) NULL,
    `adminName` VARCHAR(120) NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'ringing',
    `offerSdp` MEDIUMTEXT NOT NULL,
    `answerSdp` MEDIUMTEXT NULL,
    `endedBy` VARCHAR(20) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `answeredAt` DATETIME(3) NULL,
    `endedAt` DATETIME(3) NULL,

    INDEX `CourierCall_courierId_status_idx`(`courierId`, `status`),
    INDEX `CourierCall_status_createdAt_idx`(`status`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `CourierCall` ADD CONSTRAINT `CourierCall_courierId_fkey` FOREIGN KEY (`courierId`) REFERENCES `Courier`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
