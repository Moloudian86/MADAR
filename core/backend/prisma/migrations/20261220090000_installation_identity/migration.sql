-- Identity of this installation of MADAR School. ADDITIVE ONLY: one new table; no existing table, column or row is touched.
-- Exactly one row is created (a random UUID). It is created only if the table is empty, so running the INSERT again changes nothing.
-- Each school has its own database; this id is only a label of THIS installation (used later to recognise it), not a key inside the school's data.
CREATE TABLE `installation` (
  `id` INT NOT NULL DEFAULT 1,
  `installation_id` VARCHAR(36) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `installation_installation_id_key`(`installation_id`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO `installation` (`id`, `installation_id`)
SELECT 1, UUID() FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM `installation`);
