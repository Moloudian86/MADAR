-- Additive only: nothing is dropped, old rows keep working.
-- Old homework keeps the old behaviour: it needs an answer (default true).
ALTER TABLE `homeworks` ADD COLUMN `requires_submission` BOOLEAN NOT NULL DEFAULT true;

-- Old exams stay timetable-only entries (title and kind are NULL).
ALTER TABLE `exams` ADD COLUMN `teacher_id` INTEGER NULL,
    ADD COLUMN `title` VARCHAR(200) NULL,
    ADD COLUMN `kind` ENUM('MULTIPLE_CHOICE', 'DESCRIPTIVE') NULL;

CREATE INDEX `exams_teacher_id_idx` ON `exams`(`teacher_id`);
ALTER TABLE `exams` ADD CONSTRAINT `exams_teacher_id_fkey` FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE `exam_questions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `exam_id` INTEGER NOT NULL,
    `text` VARCHAR(1000) NOT NULL,
    `position` INTEGER NOT NULL DEFAULT 1,

    INDEX `exam_questions_exam_id_position_idx`(`exam_id`, `position`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `exam_options` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `question_id` INTEGER NOT NULL,
    `text` VARCHAR(500) NOT NULL,
    `position` INTEGER NOT NULL DEFAULT 1,
    `is_correct` BOOLEAN NOT NULL DEFAULT false,

    INDEX `exam_options_question_id_idx`(`question_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `exam_submissions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `exam_id` INTEGER NOT NULL,
    `student_id` INTEGER NOT NULL,
    `submitted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `total_count` INTEGER NULL,
    `correct_count` INTEGER NULL,
    `wrong_count` INTEGER NULL,
    `blank_count` INTEGER NULL,
    `percent` DOUBLE NULL,
    `file_name` VARCHAR(255) NULL,
    `stored_file` VARCHAR(100) NULL,
    `file_mime` VARCHAR(50) NULL,
    `file_size` INTEGER NULL,

    INDEX `exam_submissions_student_id_idx`(`student_id`),
    UNIQUE INDEX `exam_submissions_exam_id_student_id_key`(`exam_id`, `student_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `exam_answers` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `submission_id` INTEGER NOT NULL,
    `question_id` INTEGER NOT NULL,
    `option_id` INTEGER NULL,

    INDEX `exam_answers_question_id_idx`(`question_id`),
    UNIQUE INDEX `exam_answers_submission_id_question_id_key`(`submission_id`, `question_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `exam_questions` ADD CONSTRAINT `exam_questions_exam_id_fkey` FOREIGN KEY (`exam_id`) REFERENCES `exams`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `exam_options` ADD CONSTRAINT `exam_options_question_id_fkey` FOREIGN KEY (`question_id`) REFERENCES `exam_questions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `exam_submissions` ADD CONSTRAINT `exam_submissions_exam_id_fkey` FOREIGN KEY (`exam_id`) REFERENCES `exams`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `exam_submissions` ADD CONSTRAINT `exam_submissions_student_id_fkey` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `exam_answers` ADD CONSTRAINT `exam_answers_submission_id_fkey` FOREIGN KEY (`submission_id`) REFERENCES `exam_submissions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `exam_answers` ADD CONSTRAINT `exam_answers_question_id_fkey` FOREIGN KEY (`question_id`) REFERENCES `exam_questions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `exam_answers` ADD CONSTRAINT `exam_answers_option_id_fkey` FOREIGN KEY (`option_id`) REFERENCES `exam_options`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
