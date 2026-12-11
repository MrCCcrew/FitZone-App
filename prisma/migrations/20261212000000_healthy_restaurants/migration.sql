-- Healthy restaurants: suppliers of kind "restaurant" with their own public page, opening hours and meals.
ALTER TABLE `Supplier` ADD COLUMN `kind` VARCHAR(16) NOT NULL DEFAULT 'shop',
    ADD COLUMN `publicName` VARCHAR(191) NULL,
    ADD COLUMN `publicNameEn` VARCHAR(191) NULL,
    ADD COLUMN `slug` VARCHAR(80) NULL,
    ADD COLUMN `logo` TEXT NULL,
    ADD COLUMN `cover` TEXT NULL,
    ADD COLUMN `publicDescription` TEXT NULL,
    ADD COLUMN `openHours` TEXT NULL,
    ADD COLUMN `instantMinutes` INTEGER NOT NULL DEFAULT 45,
    ADD COLUMN `acceptsInstant` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `acceptsScheduled` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `scheduleDaysAhead` INTEGER NOT NULL DEFAULT 7,
    ADD COLUMN `isPaused` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `publishedAt` DATETIME(3) NULL,
    ADD COLUMN `pendingProfile` TEXT NULL,
    ADD COLUMN `pendingProfileAt` DATETIME(3) NULL,
    ADD COLUMN `pendingProfileNote` TEXT NULL;

CREATE UNIQUE INDEX `Supplier_slug_key` ON `Supplier`(`slug`);
CREATE INDEX `Supplier_kind_publishedAt_idx` ON `Supplier`(`kind`, `publishedAt`);
CREATE INDEX `Supplier_pendingProfileAt_idx` ON `Supplier`(`pendingProfileAt`);

-- Meals: optional nutrition facts.
ALTER TABLE `Product` ADD COLUMN `calories` INTEGER NULL,
    ADD COLUMN `protein` DOUBLE NULL,
    ADD COLUMN `carbs` DOUBLE NULL,
    ADD COLUMN `fat` DOUBLE NULL;

-- Restaurant orders: which restaurant, instant or pre-order, and the delivery time of a pre-order.
ALTER TABLE `Order` ADD COLUMN `restaurantId` VARCHAR(191) NULL,
    ADD COLUMN `orderType` VARCHAR(16) NULL,
    ADD COLUMN `scheduledFor` DATETIME(3) NULL;

CREATE INDEX `Order_restaurantId_scheduledFor_idx` ON `Order`(`restaurantId`, `scheduledFor`);
