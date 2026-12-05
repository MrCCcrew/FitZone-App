-- Partner categories managed from the admin. Starts with the 15 categories that were fixed in the code,
-- under the same keys, so every existing partner keeps its category.
CREATE TABLE `PartnerCategory` (
    `id` VARCHAR(191) NOT NULL,
    `key` VARCHAR(60) NOT NULL,
    `nameAr` VARCHAR(100) NOT NULL,
    `nameEn` VARCHAR(100) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `PartnerCategory_key_key`(`key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO `PartnerCategory` (`id`, `key`, `nameAr`, `nameEn`, `isActive`, `sortOrder`, `updatedAt`) VALUES
  ('pcat_beauty_center', 'beauty_center', 'سنتر تجميل', 'Beauty Center', true, 1, CURRENT_TIMESTAMP(3)),
  ('pcat_salon', 'salon', 'كوافير', 'Salon', true, 2, CURRENT_TIMESTAMP(3)),
  ('pcat_pharmacy', 'pharmacy', 'صيدلية', 'Pharmacy', true, 3, CURRENT_TIMESTAMP(3)),
  ('pcat_clinic', 'clinic', 'عيادة', 'Clinic', true, 4, CURRENT_TIMESTAMP(3)),
  ('pcat_physiotherapy', 'physiotherapy', 'علاج طبيعي', 'Physiotherapy', true, 5, CURRENT_TIMESTAMP(3)),
  ('pcat_nutrition', 'nutrition', 'دكتور تغذية', 'Nutrition', true, 6, CURRENT_TIMESTAMP(3)),
  ('pcat_nursery', 'nursery', 'حضانة', 'Nursery', true, 7, CURRENT_TIMESTAMP(3)),
  ('pcat_education', 'education', 'مركز تعليم أطفال', 'Kids Education', true, 8, CURRENT_TIMESTAMP(3)),
  ('pcat_clothing', 'clothing', 'محل ملابس نسائية', 'Women''s Clothing', true, 9, CURRENT_TIMESTAMP(3)),
  ('pcat_spa', 'spa', 'سبا وعافية', 'Spa & Wellness', true, 10, CURRENT_TIMESTAMP(3)),
  ('pcat_restaurant', 'restaurant', 'مطعم صحي', 'Healthy Restaurant', true, 11, CURRENT_TIMESTAMP(3)),
  ('pcat_sports', 'sports', 'مركز رياضي', 'Sports Center', true, 12, CURRENT_TIMESTAMP(3)),
  ('pcat_supplement', 'supplement', 'مكملات غذائية', 'Supplements', true, 13, CURRENT_TIMESTAMP(3)),
  ('pcat_services', 'services', 'خدمات أخرى', 'Other Services', true, 14, CURRENT_TIMESTAMP(3)),
  ('pcat_other', 'other', 'خدمات نسائية أخرى', 'Other Women''s Services', true, 15, CURRENT_TIMESTAMP(3));
