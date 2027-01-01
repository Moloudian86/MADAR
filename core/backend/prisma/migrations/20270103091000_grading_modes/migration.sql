-- Grading modes (descriptive / numeric / off, owner-managed) and grades that belong to an academic year.
-- Existing grades keep their score; they only gain the academic year of the student's current class
-- (or the current default year when the student has no class). No row is deleted or rewritten.
-- allow-destructive: `grades.score` becomes NULLABLE so a descriptive grade can store a level instead of a
-- number, and the new `grades.academic_year` becomes NOT NULL after the backfill below. Both only widen
-- what the columns accept / lock in values this same migration filled; no existing value is lost.
ALTER TABLE `school_info`
  ADD COLUMN `grading_mode` ENUM('AUTO', 'OFF', 'DESCRIPTIVE', 'NUMERIC') NOT NULL DEFAULT 'AUTO',
  ADD COLUMN `descriptive_max_grade` INT NOT NULL DEFAULT 6;

ALTER TABLE `grades`
  ADD COLUMN `academic_year` VARCHAR(20) NULL,
  ADD COLUMN `level` ENUM('VERY_GOOD', 'GOOD', 'ACCEPTABLE', 'NEEDS_EFFORT') NULL;

UPDATE `grades` g
  JOIN `students` s ON s.`id` = g.`student_id`
  LEFT JOIN `classes` c ON c.`id` = s.`class_id`
   SET g.`academic_year` = COALESCE(c.`academic_year`, '1405-1406')
 WHERE g.`academic_year` IS NULL;

ALTER TABLE `grades`
  MODIFY `academic_year` VARCHAR(20) NOT NULL,
  MODIFY `score` DECIMAL(5, 2) NULL;

CREATE INDEX `grades_student_id_subject_id_academic_year_term_idx`
  ON `grades` (`student_id`, `subject_id`, `academic_year`, `term`);
