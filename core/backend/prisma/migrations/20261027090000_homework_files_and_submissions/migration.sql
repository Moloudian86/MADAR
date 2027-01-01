-- AlterTable
ALTER TABLE `homeworks` ADD COLUMN `is_active` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `attachment_name` VARCHAR(255) NULL,
    ADD COLUMN `attachment_file` VARCHAR(100) NULL,
    ADD COLUMN `attachment_mime` VARCHAR(50) NULL;

-- CreateTable
CREATE TABLE `homework_submissions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `homework_id` INTEGER NOT NULL,
    `student_id` INTEGER NOT NULL,
    `note` VARCHAR(1000) NULL,
    `file_name` VARCHAR(255) NULL,
    `stored_file` VARCHAR(100) NULL,
    `file_mime` VARCHAR(50) NULL,
    `file_size` INTEGER NULL,
    `submitted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `homework_submissions_student_id_idx`(`student_id`),
    UNIQUE INDEX `homework_submissions_homework_id_student_id_key`(`homework_id`, `student_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `homework_submissions` ADD CONSTRAINT `homework_submissions_homework_id_fkey` FOREIGN KEY (`homework_id`) REFERENCES `homeworks`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `homework_submissions` ADD CONSTRAINT `homework_submissions_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
