-- FitZone R19 D131.
-- Run only against an explicitly approved isolated test database.
-- Do not apply to production during this batch.

CREATE TABLE `CoachCustomerMemory` (
    `userId` VARCHAR(191) NOT NULL,
    `consentEnabled` BOOLEAN NOT NULL DEFAULT false,
    `interestsJson` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `CoachCustomerMemory`
ADD CONSTRAINT `CoachCustomerMemory_userId_fkey`
FOREIGN KEY (`userId`) REFERENCES `User`(`id`)
ON DELETE CASCADE ON UPDATE CASCADE;