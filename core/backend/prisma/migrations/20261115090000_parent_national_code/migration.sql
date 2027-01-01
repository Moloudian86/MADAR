-- Parents may log in with their national code. ADDITIVE ONLY: one new optional column in `parents` (+ unique index) and one in `enrollments`. Nothing is changed or deleted;
-- existing parents get NULL and keep logging in with their mobile number until the admin enters their national code.
ALTER TABLE `parents` ADD COLUMN `national_code` VARCHAR(10) NULL;
ALTER TABLE `enrollments` ADD COLUMN `parent_national_code` VARCHAR(10) NULL;
CREATE UNIQUE INDEX `parents_national_code_key` ON `parents`(`national_code`);
