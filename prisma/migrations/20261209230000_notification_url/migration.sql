-- Campaigns sent from the admin's push screen are also kept as in-site notifications (with their link),
-- so customers who never turned notifications on still see them on the site.
ALTER TABLE `Notification` ADD COLUMN `url` VARCHAR(500) NULL;

CREATE INDEX `Notification_userId_isRead_createdAt_idx` ON `Notification`(`userId`, `isRead`, `createdAt`);
