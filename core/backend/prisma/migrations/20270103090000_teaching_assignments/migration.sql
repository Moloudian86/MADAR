-- Teaching assignments: "who teaches subject Y in class X", independent of the weekly timetable.
-- ADDITIVE ONLY: one new table; no existing table, column or row is changed or deleted.
-- Backfill: the distinct (class, subject, teacher) pairs that already exist in the timetable
-- (class_subjects with a teacher). If the timetable somehow names several teachers for the same
-- class + subject, the smallest teacher id wins (one teacher per class + subject); the admin can
-- change it afterwards in the class teachers screen. Timetable rows themselves are untouched.
CREATE TABLE `teaching_assignments` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `class_id` INT NOT NULL,
  `subject_id` INT NOT NULL,
  `teacher_id` INT NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `teaching_assignments_class_id_subject_id_key` (`class_id`, `subject_id`),
  INDEX `teaching_assignments_subject_id_idx` (`subject_id`),
  INDEX `teaching_assignments_teacher_id_idx` (`teacher_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `teaching_assignments`
  ADD CONSTRAINT `teaching_assignments_class_id_fkey` FOREIGN KEY (`class_id`) REFERENCES `classes` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `teaching_assignments_subject_id_fkey` FOREIGN KEY (`subject_id`) REFERENCES `subjects` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `teaching_assignments_teacher_id_fkey` FOREIGN KEY (`teacher_id`) REFERENCES `teachers` (`id`) ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO `teaching_assignments` (`class_id`, `subject_id`, `teacher_id`, `created_at`, `updated_at`)
SELECT `class_id`, `subject_id`, MIN(`teacher_id`), NOW(3), NOW(3)
  FROM `class_subjects`
 WHERE `teacher_id` IS NOT NULL
 GROUP BY `class_id`, `subject_id`;
