CREATE TABLE `InvoiceEmailOutbox` (
    `id` VARCHAR(191) NOT NULL,
    `deliveryKey` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(50) NOT NULL,
    `entityId` VARCHAR(191) NOT NULL,
    `recipientEmail` VARCHAR(320) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `nextAttemptAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lockedUntil` DATETIME(3) NULL,
    `sentAt` DATETIME(3) NULL,
    `lastError` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `InvoiceEmailOutbox_deliveryKey_key` (`deliveryKey`),
    INDEX `InvoiceEmailOutbox_status_nextAttemptAt_idx` (`status`, `nextAttemptAt`),
    INDEX `InvoiceEmailOutbox_lockedUntil_idx` (`lockedUntil`),
    INDEX `InvoiceEmailOutbox_kind_entityId_idx` (`kind`, `entityId`),

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;