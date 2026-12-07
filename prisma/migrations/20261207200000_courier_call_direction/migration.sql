-- Courier app: the courier can call the office too. One new column with a default; existing calls stay "to_courier".
ALTER TABLE `CourierCall` ADD COLUMN `direction` VARCHAR(20) NOT NULL DEFAULT 'to_courier';
