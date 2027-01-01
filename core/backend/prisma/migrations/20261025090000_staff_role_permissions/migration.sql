-- AlterTable
ALTER TABLE `users` ADD COLUMN `permissions` JSON NULL,
    ADD COLUMN `position` VARCHAR(150) NULL,
    MODIFY `role` ENUM('ADMIN', 'TEACHER', 'STUDENT', 'PARENT', 'STAFF') NOT NULL;
