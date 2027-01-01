-- Site feature management (hide from menu / disable per role). ADDITIVE ONLY: one new table; no existing table or column is touched,
-- nothing is deleted. An empty table means every part is fully available (the current behaviour of the site).
CREATE TABLE `feature_settings` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `module_key` VARCHAR(40) NOT NULL,
  `role` ENUM('ADMIN', 'TEACHER', 'STUDENT', 'PARENT', 'STAFF') NOT NULL,
  `hidden_from_menu` BOOLEAN NOT NULL DEFAULT false,
  `disabled` BOOLEAN NOT NULL DEFAULT false,
  `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `feature_settings_module_key_role_key`(`module_key`, `role`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
