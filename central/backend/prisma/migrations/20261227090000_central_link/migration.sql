-- MADAR Central, Task 5 (connection to School installations). ADDITIVE ONLY: three optional columns on `schools` and two new tables.
-- No existing column, table, index or value is changed or deleted. Run it only on the CENTRAL database.

-- AlterTable: branding that Central sends to the installation (NULL = product defaults)
ALTER TABLE `schools`
    ADD COLUMN `logo_url` VARCHAR(500) NULL,
    ADD COLUMN `primary_color` VARCHAR(7) NULL,
    ADD COLUMN `accent_color` VARCHAR(7) NULL;

-- CreateTable: the one installation of a school (public key only; no secret)
CREATE TABLE `school_installations` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `school_id` INTEGER NOT NULL,
    `installation_id` VARCHAR(36) NOT NULL,
    `public_key` VARCHAR(120) NOT NULL,
    `status` ENUM('CONNECTED', 'DISCONNECTED') NOT NULL DEFAULT 'CONNECTED',
    `activated_at` DATETIME(3) NOT NULL,
    `last_seen_at` DATETIME(3) NULL,
    `core_version` VARCHAR(20) NULL,
    `schema_version` VARCHAR(100) NULL,
    `applied_config_version` VARCHAR(16) NULL,
    `disabled_at` DATETIME(3) NULL,
    `disabled_reason` VARCHAR(300) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `school_installations_school_id_key`(`school_id`),
    UNIQUE INDEX `school_installations_installation_id_key`(`installation_id`),
    INDEX `school_installations_status_last_seen_at_idx`(`status`, `last_seen_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: one-time nonces of signed requests (replay protection)
CREATE TABLE `connection_nonces` (
    `id` BIGINT NOT NULL AUTO_INCREMENT,
    `installation_id` VARCHAR(36) NOT NULL,
    `nonce` VARCHAR(32) NOT NULL,
    `seen_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `connection_nonces_seen_at_idx`(`seen_at`),
    UNIQUE INDEX `connection_nonces_installation_id_nonce_key`(`installation_id`, `nonce`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `school_installations` ADD CONSTRAINT `school_installations_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
