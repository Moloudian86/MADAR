-- Dynamic academic grades. ADDITIVE ONLY: one new table; no existing table or column is touched, nothing is deleted.
-- The existing columns (students.grade_level / entry_grade, classes.grade_level, subjects.grade_level, enrollments.grade_level)
-- keep their numbers; this table gives each number a name and an order.
-- (makes sure the Persian names below are read as UTF-8 whatever tool applies this file)
SET NAMES utf8mb4;

CREATE TABLE `grade_levels` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `level` INT NOT NULL,
  `name` VARCHAR(60) NOT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `is_active` BOOLEAN NOT NULL DEFAULT true,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `grade_levels_level_key`(`level`),
  UNIQUE INDEX `grade_levels_name_key`(`name`),
  INDEX `grade_levels_sort_order_idx`(`sort_order`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Safe conversion of the current data: the six grades the school already uses become rows (same numbers, so every link stays valid) ...
INSERT INTO `grade_levels` (`level`, `name`, `sort_order`, `is_active`, `updated_at`) VALUES
  (1, 'اول', 1, true, CURRENT_TIMESTAMP(3)), (2, 'دوم', 2, true, CURRENT_TIMESTAMP(3)), (3, 'سوم', 3, true, CURRENT_TIMESTAMP(3)),
  (4, 'چهارم', 4, true, CURRENT_TIMESTAMP(3)), (5, 'پنجم', 5, true, CURRENT_TIMESTAMP(3)), (6, 'ششم', 6, true, CURRENT_TIMESTAMP(3));

-- ... and any OTHER number that already exists anywhere in the data gets a row too (named «پایهٔ N»), so nothing is left without a grade.
INSERT INTO `grade_levels` (`level`, `name`, `sort_order`, `is_active`, `updated_at`)
SELECT g.`level`, CONCAT('پایهٔ ', g.`level`), g.`level`, true, CURRENT_TIMESTAMP(3) FROM (
  SELECT `grade_level` AS `level` FROM `students` UNION SELECT `entry_grade` FROM `students`
  UNION SELECT `grade_level` FROM `classes` UNION SELECT `grade_level` FROM `subjects` WHERE `grade_level` IS NOT NULL
  UNION SELECT `grade_level` FROM `enrollments`
) g WHERE g.`level` IS NOT NULL AND g.`level` NOT IN (SELECT `level` FROM `grade_levels`);
