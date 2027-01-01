-- ============================================================================
-- Fixed online rooms (OnlineRoom) and the link from OnlineSession to its room.
--
-- Additive and safe for existing data:
--   * nothing is dropped, no column is renamed, no row is deleted;
--   * online_sessions.join_url only becomes NULLable (sessions that use a room keep the link in the room);
--   * old sessions keep their own link (join_url / access_note) until they are attached to a room.
-- ============================================================================

-- AlterTable
ALTER TABLE `online_sessions` ADD COLUMN `room_id` INTEGER NULL,
    MODIFY `join_url` VARCHAR(1000) NULL;

-- CreateTable
CREATE TABLE `online_rooms` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `class_id` INTEGER NOT NULL,
    `platform` ENUM('SKYROOM', 'FANOTECH', 'OTHER') NOT NULL,
    `platform_label` VARCHAR(80) NULL,
    `title` VARCHAR(200) NOT NULL,
    `join_url` VARCHAR(1000) NOT NULL,
    `access_note` VARCHAR(300) NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `unique_active_key` VARCHAR(40) NULL,
    `created_by_id` INTEGER NULL,
    `updated_by_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `online_rooms_unique_active_key_key`(`unique_active_key`),
    INDEX `online_rooms_class_id_is_active_idx`(`class_id`, `is_active`),
    INDEX `online_rooms_created_by_id_idx`(`created_by_id`),
    INDEX `online_rooms_updated_by_id_idx`(`updated_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `online_sessions_room_id_starts_at_idx` ON `online_sessions`(`room_id`, `starts_at`);

-- AddForeignKey
ALTER TABLE `online_sessions` ADD CONSTRAINT `online_sessions_room_id_fkey` FOREIGN KEY (`room_id`) REFERENCES `online_rooms`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `online_rooms` ADD CONSTRAINT `online_rooms_class_id_fkey` FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `online_rooms` ADD CONSTRAINT `online_rooms_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `online_rooms` ADD CONSTRAINT `online_rooms_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- ============================================================================
-- DATA MOVE (existing sessions -> rooms), cautious on purpose.
--
-- A room is created ONLY for a (class, platform) pair whose existing sessions ALL carry exactly the same link,
-- the same room password / note and the same platform label: then there is no doubt which link is "the room".
-- ALL comparisons are BYTE-exact (BINARY): the table collation is case-insensitive, so without BINARY two links or passwords
-- that differ only in upper / lower case (paths and passwords are case-sensitive) would wrongly count as identical.
-- NULL and an empty note are also treated as different.
-- Pairs whose sessions carry different links are AMBIGUOUS: nothing is guessed, those sessions keep their own link
-- (room_id stays NULL) and the admin attaches them to a room by hand (see the README of this task).
-- Sessions are attached only when their own link is identical to the room's link. Nothing is deleted or overwritten:
-- the old join_url / access_note of every session stay as they are.
-- On an empty table (for example the Prisma shadow database) these statements do nothing.
-- ============================================================================

INSERT INTO `online_rooms` (`class_id`, `platform`, `platform_label`, `title`, `join_url`, `access_note`, `is_active`, `unique_active_key`, `created_at`, `updated_at`)
SELECT s.`class_id`,
       s.`platform`,
       MIN(s.`platform_label`),
       CONCAT('اتاق آنلاین ', c.`name`),
       MIN(s.`join_url`),
       MIN(s.`access_note`),
       true,
       CONCAT(s.`class_id`, ':', s.`platform`),
       CURRENT_TIMESTAMP(3),
       CURRENT_TIMESTAMP(3)
FROM `online_sessions` s
JOIN `classes` c ON c.`id` = s.`class_id`
WHERE s.`join_url` IS NOT NULL
GROUP BY s.`class_id`, s.`platform`, c.`name`
HAVING COUNT(DISTINCT BINARY s.`join_url`) = 1
   AND COUNT(*) = COUNT(s.`join_url`)
   AND COUNT(DISTINCT BINARY s.`access_note`) <= 1
   AND COUNT(s.`access_note`) IN (0, COUNT(*))
   AND COUNT(DISTINCT BINARY s.`platform_label`) <= 1
   AND COUNT(s.`platform_label`) IN (0, COUNT(*));

UPDATE `online_sessions` s
JOIN `online_rooms` r ON r.`class_id` = s.`class_id` AND r.`platform` = s.`platform` AND r.`is_active` = true
SET s.`room_id` = r.`id`
WHERE s.`room_id` IS NULL
  AND BINARY s.`join_url` = BINARY r.`join_url`
  AND BINARY s.`access_note` <=> BINARY r.`access_note`;
