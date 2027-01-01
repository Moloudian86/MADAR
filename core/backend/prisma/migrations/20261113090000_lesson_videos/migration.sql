-- Video library (recorded lessons hosted on Aparat). ADDITIVE ONLY: one new table, nothing existing is changed or deleted.
-- Only text is stored: title, description and the Aparat video id. No video file.

-- CreateTable
CREATE TABLE `lesson_videos` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `class_id` INTEGER NOT NULL,
    `subject_id` INTEGER NOT NULL,
    `teacher_id` INTEGER NULL,
    `title` VARCHAR(200) NOT NULL,
    `description` TEXT NULL,
    `aparat_hash` VARCHAR(40) NOT NULL,
    `is_published` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `lesson_videos_class_id_is_published_created_at_idx`(`class_id`, `is_published`, `created_at`),
    INDEX `lesson_videos_subject_id_idx`(`subject_id`),
    INDEX `lesson_videos_teacher_id_idx`(`teacher_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci ENGINE=InnoDB;

-- AddForeignKey
ALTER TABLE `lesson_videos` ADD CONSTRAINT `lesson_videos_class_id_fkey` FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lesson_videos` ADD CONSTRAINT `lesson_videos_subject_id_fkey` FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lesson_videos` ADD CONSTRAINT `lesson_videos_teacher_id_fkey` FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
