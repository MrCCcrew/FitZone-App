-- FitZone 2027: store cycle — shop portal, shop fulfilments, price list history,
-- shop settlements, courier remittances, cash-on-delivery follow-up, returns.
-- Adds columns and tables only; no existing data is changed or removed.

-- User: link a portal login to its shop
ALTER TABLE `User` ADD COLUMN `supplierId` VARCHAR(191) NULL;
CREATE INDEX `User_supplierId_idx` ON `User`(`supplierId`);

-- Product: shop-submitted products and shop availability
ALTER TABLE `Product`
    ADD COLUMN `supplierSku` VARCHAR(191) NULL,
    ADD COLUMN `approvalStatus` VARCHAR(191) NOT NULL DEFAULT 'approved',
    ADD COLUMN `approvalNote` TEXT NULL,
    ADD COLUMN `submittedAt` DATETIME(3) NULL,
    ADD COLUMN `supplierAvailable` BOOLEAN NOT NULL DEFAULT true;
CREATE INDEX `Product_approvalStatus_idx` ON `Product`(`approvalStatus`);

-- Order: cash-on-delivery follow-up and real courier costs
ALTER TABLE `Order`
    ADD COLUMN `codStatus` VARCHAR(191) NULL,
    ADD COLUMN `codCollectedAmount` DECIMAL(18, 2) NULL,
    ADD COLUMN `codCollectedAt` DATETIME(3) NULL,
    ADD COLUMN `courierShippingCost` DECIMAL(18, 2) NULL,
    ADD COLUMN `courierCodFee` DECIMAL(18, 2) NULL,
    ADD COLUMN `shippedAt` DATETIME(3) NULL;
CREATE INDEX `Order_codStatus_idx` ON `Order`(`codStatus`);

-- Supplier: portal and store-cycle settings
ALTER TABLE `Supplier`
    ADD COLUMN `email` VARCHAR(191) NULL,
    ADD COLUMN `pickupAddress` TEXT NULL,
    ADD COLUMN `fulfillmentMode` VARCHAR(191) NOT NULL DEFAULT 'via_club',
    ADD COLUMN `settlementMode` VARCHAR(191) NOT NULL DEFAULT 'cost_price',
    ADD COLUMN `portalEnabled` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `portalCanAddProducts` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `portalCanEditPrices` BOOLEAN NOT NULL DEFAULT true;

-- DeliveryCompany: tracking link for customers
ALTER TABLE `DeliveryCompany` ADD COLUMN `trackingUrlTemplate` VARCHAR(191) NULL;

CREATE TABLE `SupplierFulfillment` (
    `id` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `supplierId` VARCHAR(191) NOT NULL,
    `mode` VARCHAR(191) NOT NULL,
    `settlementMode` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'new',
    `salesTotal` DECIMAL(18, 2) NOT NULL,
    `supplierTotal` DECIMAL(18, 2) NOT NULL,
    `commissionTotal` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `rejectReason` TEXT NULL,
    `supplierNote` TEXT NULL,
    `acknowledgedAt` DATETIME(3) NULL,
    `acceptedAt` DATETIME(3) NULL,
    `readyAt` DATETIME(3) NULL,
    `handedOverAt` DATETIME(3) NULL,
    `deliveredAt` DATETIME(3) NULL,
    `cancelledAt` DATETIME(3) NULL,
    `settlementId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `SupplierFulfillment_orderId_supplierId_key`(`orderId`, `supplierId`),
    INDEX `SupplierFulfillment_supplierId_status_createdAt_idx`(`supplierId`, `status`, `createdAt`),
    INDEX `SupplierFulfillment_settlementId_idx`(`settlementId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `SupplierFulfillmentLine` (
    `id` VARCHAR(191) NOT NULL,
    `fulfillmentId` VARCHAR(191) NOT NULL,
    `orderItemId` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `unitPrice` DECIMAL(18, 2) NOT NULL,
    `unitSupplierAmount` DECIMAL(18, 2) NOT NULL,
    `returnedQuantity` INTEGER NOT NULL DEFAULT 0,

    UNIQUE INDEX `SupplierFulfillmentLine_orderItemId_key`(`orderItemId`),
    INDEX `SupplierFulfillmentLine_fulfillmentId_idx`(`fulfillmentId`),
    INDEX `SupplierFulfillmentLine_productId_idx`(`productId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `SupplierPriceChange` (
    `id` VARCHAR(191) NOT NULL,
    `supplierId` VARCHAR(191) NOT NULL,
    `productId` VARCHAR(191) NOT NULL,
    `oldCost` DECIMAL(18, 2) NULL,
    `newCost` DECIMAL(18, 2) NOT NULL,
    `changedByUserId` VARCHAR(191) NULL,
    `source` VARCHAR(191) NOT NULL DEFAULT 'admin',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `SupplierPriceChange_supplierId_createdAt_idx`(`supplierId`, `createdAt`),
    INDEX `SupplierPriceChange_productId_createdAt_idx`(`productId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `SupplierSettlement` (
    `id` VARCHAR(191) NOT NULL,
    `number` VARCHAR(191) NOT NULL,
    `supplierId` VARCHAR(191) NOT NULL,
    `periodFrom` DATETIME(3) NOT NULL,
    `periodTo` DATETIME(3) NOT NULL,
    `salesTotal` DECIMAL(18, 2) NOT NULL,
    `supplierDue` DECIMAL(18, 2) NOT NULL,
    `commissionTotal` DECIMAL(18, 2) NOT NULL,
    `returnsDeduction` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `adjustments` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `netPayable` DECIMAL(18, 2) NOT NULL,
    `paidAmount` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `status` VARCHAR(191) NOT NULL DEFAULT 'draft',
    `paymentReference` VARCHAR(191) NULL,
    `notes` TEXT NULL,
    `issuedAt` DATETIME(3) NULL,
    `paidAt` DATETIME(3) NULL,
    `createdByUserId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `SupplierSettlement_number_key`(`number`),
    INDEX `SupplierSettlement_supplierId_createdAt_idx`(`supplierId`, `createdAt`),
    INDEX `SupplierSettlement_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CourierRemittance` (
    `id` VARCHAR(191) NOT NULL,
    `number` VARCHAR(191) NOT NULL,
    `deliveryCompanyId` VARCHAR(191) NOT NULL,
    `reference` VARCHAR(191) NULL,
    `statementDate` DATETIME(3) NOT NULL,
    `transferredAt` DATETIME(3) NULL,
    `grossCollected` DECIMAL(18, 2) NOT NULL,
    `totalFees` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `netTransferred` DECIMAL(18, 2) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'draft',
    `notes` TEXT NULL,
    `createdByUserId` VARCHAR(191) NULL,
    `confirmedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `CourierRemittance_number_key`(`number`),
    INDEX `CourierRemittance_deliveryCompanyId_statementDate_idx`(`deliveryCompanyId`, `statementDate`),
    INDEX `CourierRemittance_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CourierRemittanceLine` (
    `id` VARCHAR(191) NOT NULL,
    `remittanceId` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NULL,
    `reference` VARCHAR(191) NULL,
    `collectedAmount` DECIMAL(18, 2) NOT NULL,
    `shippingFee` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `codFee` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `netAmount` DECIMAL(18, 2) NOT NULL,
    `expectedAmount` DECIMAL(18, 2) NULL,
    `matchStatus` VARCHAR(191) NOT NULL,
    `note` TEXT NULL,

    INDEX `CourierRemittanceLine_remittanceId_idx`(`remittanceId`),
    INDEX `CourierRemittanceLine_orderId_idx`(`orderId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ReturnRequest` (
    `id` VARCHAR(191) NOT NULL,
    `number` VARCHAR(191) NOT NULL,
    `orderId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'requested',
    `reason` VARCHAR(191) NOT NULL,
    `customerNote` TEXT NULL,
    `adminNote` TEXT NULL,
    `refundMethod` VARCHAR(191) NULL,
    `refundAmount` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `shippingRefund` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `restock` BOOLEAN NOT NULL DEFAULT true,
    `chargeSupplier` BOOLEAN NOT NULL DEFAULT true,
    `supplierDeduction` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `deductedInSettlementId` VARCHAR(191) NULL,
    `handledById` VARCHAR(191) NULL,
    `requestedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `approvedAt` DATETIME(3) NULL,
    `rejectedAt` DATETIME(3) NULL,
    `receivedAt` DATETIME(3) NULL,
    `refundedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ReturnRequest_number_key`(`number`),
    INDEX `ReturnRequest_orderId_idx`(`orderId`),
    INDEX `ReturnRequest_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `ReturnRequest_status_createdAt_idx`(`status`, `createdAt`),
    INDEX `ReturnRequest_deductedInSettlementId_idx`(`deductedInSettlementId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ReturnItem` (
    `id` VARCHAR(191) NOT NULL,
    `returnId` VARCHAR(191) NOT NULL,
    `orderItemId` VARCHAR(191) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `unitPrice` DECIMAL(18, 2) NOT NULL,
    `restocked` BOOLEAN NOT NULL DEFAULT false,

    INDEX `ReturnItem_returnId_idx`(`returnId`),
    INDEX `ReturnItem_orderItemId_idx`(`orderItemId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Foreign keys
ALTER TABLE `User` ADD CONSTRAINT `User_supplierId_fkey` FOREIGN KEY (`supplierId`) REFERENCES `Supplier`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `SupplierFulfillment` ADD CONSTRAINT `SupplierFulfillment_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `Order`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `SupplierFulfillment` ADD CONSTRAINT `SupplierFulfillment_supplierId_fkey` FOREIGN KEY (`supplierId`) REFERENCES `Supplier`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `SupplierFulfillment` ADD CONSTRAINT `SupplierFulfillment_settlementId_fkey` FOREIGN KEY (`settlementId`) REFERENCES `SupplierSettlement`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `SupplierFulfillmentLine` ADD CONSTRAINT `SupplierFulfillmentLine_fulfillmentId_fkey` FOREIGN KEY (`fulfillmentId`) REFERENCES `SupplierFulfillment`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `SupplierFulfillmentLine` ADD CONSTRAINT `SupplierFulfillmentLine_orderItemId_fkey` FOREIGN KEY (`orderItemId`) REFERENCES `OrderItem`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `SupplierFulfillmentLine` ADD CONSTRAINT `SupplierFulfillmentLine_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `Product`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `SupplierPriceChange` ADD CONSTRAINT `SupplierPriceChange_supplierId_fkey` FOREIGN KEY (`supplierId`) REFERENCES `Supplier`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `SupplierPriceChange` ADD CONSTRAINT `SupplierPriceChange_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `Product`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `SupplierSettlement` ADD CONSTRAINT `SupplierSettlement_supplierId_fkey` FOREIGN KEY (`supplierId`) REFERENCES `Supplier`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `CourierRemittance` ADD CONSTRAINT `CourierRemittance_deliveryCompanyId_fkey` FOREIGN KEY (`deliveryCompanyId`) REFERENCES `DeliveryCompany`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `CourierRemittanceLine` ADD CONSTRAINT `CourierRemittanceLine_remittanceId_fkey` FOREIGN KEY (`remittanceId`) REFERENCES `CourierRemittance`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `CourierRemittanceLine` ADD CONSTRAINT `CourierRemittanceLine_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `Order`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `ReturnRequest` ADD CONSTRAINT `ReturnRequest_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `Order`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ReturnItem` ADD CONSTRAINT `ReturnItem_returnId_fkey` FOREIGN KEY (`returnId`) REFERENCES `ReturnRequest`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ReturnItem` ADD CONSTRAINT `ReturnItem_orderItemId_fkey` FOREIGN KEY (`orderItemId`) REFERENCES `OrderItem`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
