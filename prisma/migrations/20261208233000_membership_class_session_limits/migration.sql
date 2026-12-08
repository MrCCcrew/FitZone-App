-- Per-class session limits frozen on each new membership. Existing memberships unchanged (NULL).
ALTER TABLE `UserMembership` ADD COLUMN `classSessionLimits` TEXT NULL;
