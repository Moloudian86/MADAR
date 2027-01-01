-- Additive and non-destructive: the national code of a teacher (login name). NULL for existing teachers until the admin enters it. UNIQUE allows many NULLs.
ALTER TABLE `teachers` ADD COLUMN `national_code` VARCHAR(10) NULL;
CREATE UNIQUE INDEX `teachers_national_code_key` ON `teachers`(`national_code`);
