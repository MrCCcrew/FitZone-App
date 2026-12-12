-- Healthy restaurants: subscription packages, customers' subscriptions and their deliveries.
CREATE TABLE `MealPlan` (
    `id` VARCHAR(191) NOT NULL,
    `restaurantId` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `period` VARCHAR(16) NOT NULL,
    `totalMeals` INTEGER NOT NULL,
    `price` DOUBLE NOT NULL,
    `discountPercent` DOUBLE NOT NULL DEFAULT 0,
    `status` VARCHAR(16) NOT NULL DEFAULT 'pending',
    `pendingEdit` TEXT NULL,
    `pendingEditAt` DATETIME(3) NULL,
    `reviewNote` TEXT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `deletedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `MealPlan_restaurantId_status_idx`(`restaurantId`, `status`),
    INDEX `MealPlan_pendingEditAt_idx`(`pendingEditAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `MealSubscription` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `restaurantId` VARCHAR(191) NOT NULL,
    `planId` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `planName` VARCHAR(191) NOT NULL,
    `period` VARCHAR(16) NOT NULL,
    `totalMeals` INTEGER NOT NULL,
    `mealsPerDelivery` INTEGER NOT NULL,
    `deliveries` INTEGER NOT NULL,
    `intervalDays` INTEGER NOT NULL,
    `deliveryMinutes` INTEGER NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'pending_payment',
    `preferredMealIds` TEXT NOT NULL,
    `recipientName` VARCHAR(191) NULL,
    `recipientPhone` VARCHAR(191) NULL,
    `address` TEXT NULL,
    `customerLat` DOUBLE NULL,
    `customerLng` DOUBLE NULL,
    `deliveryOptionId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `MealSubscription_orderId_key`(`orderId`),
    INDEX `MealSubscription_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `MealSubscription_restaurantId_status_idx`(`restaurantId`, `status`),
    INDEX `MealSubscription_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `MealSubscriptionDelivery` (
    `id` VARCHAR(191) NOT NULL,
    `subscriptionId` VARCHAR(191) NOT NULL,
    `seq` INTEGER NOT NULL,
    `deliverAt` DATETIME(3) NOT NULL,
    `items` TEXT NOT NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'scheduled',
    `orderId` VARCHAR(191) NULL,
    `postponedFrom` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `MealSubscriptionDelivery_orderId_key`(`orderId`),
    UNIQUE INDEX `MealSubscriptionDelivery_subscriptionId_seq_key`(`subscriptionId`, `seq`),
    INDEX `MealSubscriptionDelivery_status_deliverAt_idx`(`status`, `deliverAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `MealSubscriptionDelivery` ADD CONSTRAINT `MealSubscriptionDelivery_subscriptionId_fkey` FOREIGN KEY (`subscriptionId`) REFERENCES `MealSubscription`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
