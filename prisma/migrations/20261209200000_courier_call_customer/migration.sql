-- Courier calls a customer of one of his orders from the app (she answers on the website).
ALTER TABLE `CourierCall` ADD COLUMN `orderId` VARCHAR(191) NULL,
    ADD COLUMN `customerUserId` VARCHAR(191) NULL;

CREATE INDEX `CourierCall_customerUserId_status_idx` ON `CourierCall`(`customerUserId`, `status`);
