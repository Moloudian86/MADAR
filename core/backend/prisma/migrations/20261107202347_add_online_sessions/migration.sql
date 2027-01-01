-- ============================================================================
-- FIXED (was broken): the original version of this migration, in addition to
-- creating `online_sessions`, also tried to DROP the indexes backing
-- `classes_homeroom_teacher_id_fkey` and `exam_answers_option_id_fkey` while
-- those foreign keys were still active, and then re-ADD nearly every foreign
-- key already created by earlier migrations (on `teachers`, `students`,
-- `parents`, `parent_students`, `classes`, `class_subjects`, `exams`,
-- `exam_questions`, `exam_options`, `exam_submissions`, `exam_answers`,
-- `grades`, `attendance`, `homeworks`, `homework_submissions`, `news`,
-- `events`, `gallery_images`). On a fresh database that fails immediately
-- (Error 1553, then Error 1826 "Duplicate foreign key constraint name").
--
-- This version keeps only what is actually new here: the `online_sessions`
-- table itself and its five foreign keys. The `class_id` foreign key uses
-- ON DELETE CASCADE (not the original's RESTRICT) to match schema.prisma and
-- what was actually applied to the database by the follow-up migration
-- `20261108010000_fix_online_sessions_fk` - which this version now replaces,
-- so that migration has been turned into a no-op (see its own file).
-- ============================================================================

-- CreateTable
CREATE TABLE `online_sessions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `title` VARCHAR(200) NOT NULL,
    `description` TEXT NULL,
    `class_id` INTEGER NOT NULL,
    `subject_id` INTEGER NULL,
    `teacher_id` INTEGER NULL,
    `starts_at` DATETIME(3) NOT NULL,
    `ends_at` DATETIME(3) NOT NULL,
    `platform` ENUM('SKYROOM', 'FANOTECH', 'OTHER') NOT NULL,
    `platform_label` VARCHAR(80) NULL,
    `join_url` VARCHAR(1000) NOT NULL,
    `access_note` VARCHAR(300) NULL,
    `external_room_id` VARCHAR(100) NULL,
    `external_meta` JSON NULL,
    `status` ENUM('SCHEDULED', 'CANCELLED', 'COMPLETED') NOT NULL DEFAULT 'SCHEDULED',
    `cancel_reason` VARCHAR(300) NULL,
    `cancelled_at` DATETIME(3) NULL,
    `created_by_id` INTEGER NULL,
    `updated_by_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `online_sessions_class_id_starts_at_idx`(`class_id`, `starts_at`),
    INDEX `online_sessions_teacher_id_starts_at_idx`(`teacher_id`, `starts_at`),
    INDEX `online_sessions_status_starts_at_idx`(`status`, `starts_at`),
    INDEX `online_sessions_starts_at_idx`(`starts_at`),
    INDEX `online_sessions_subject_id_idx`(`subject_id`),
    INDEX `online_sessions_created_by_id_idx`(`created_by_id`),
    INDEX `online_sessions_updated_by_id_idx`(`updated_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `online_sessions` ADD CONSTRAINT `online_sessions_class_id_fkey` FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `online_sessions` ADD CONSTRAINT `online_sessions_subject_id_fkey` FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `online_sessions` ADD CONSTRAINT `online_sessions_teacher_id_fkey` FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `online_sessions` ADD CONSTRAINT `online_sessions_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `online_sessions` ADD CONSTRAINT `online_sessions_updated_by_id_fkey` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
