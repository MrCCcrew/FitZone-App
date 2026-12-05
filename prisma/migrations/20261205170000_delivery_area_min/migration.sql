-- Delivery options: area covered + minimum cart. Empty columns, existing options unchanged.
ALTER TABLE `DeliveryOption` ADD COLUMN `area` VARCHAR(100) NULL,
    ADD COLUMN `minOrderTotal` DOUBLE NULL;
