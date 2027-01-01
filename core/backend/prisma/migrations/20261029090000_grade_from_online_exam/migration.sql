-- Additive only: nothing is dropped or changed, old rows keep working (their exam_id stays NULL).
-- A grade can come from an online exam: one row per (exam, student). MySQL allows many NULLs in a unique index, so hand-entered grades are not affected.
ALTER TABLE `grades` ADD COLUMN `exam_id` INTEGER NULL;
CREATE UNIQUE INDEX `grades_exam_id_student_id_key` ON `grades`(`exam_id`, `student_id`);
ALTER TABLE `grades` ADD CONSTRAINT `grades_exam_id_fkey` FOREIGN KEY (`exam_id`) REFERENCES `exams`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
