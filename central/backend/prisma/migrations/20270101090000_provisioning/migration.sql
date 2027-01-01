-- Task 6.3: automatic installation creation (local Docker provisioning).
-- No secret is stored in this table (no database password, JWT secret, private key or admin password).
CREATE TABLE `school_provisionings` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `school_id` INTEGER NOT NULL,
    `slug` VARCHAR(32) NOT NULL,
    `status` ENUM('PROVISIONING', 'READY', 'FAILED') NOT NULL DEFAULT 'PROVISIONING',
    `port` INTEGER NOT NULL,
    `url` VARCHAR(255) NOT NULL,
    `container_name` VARCHAR(80) NOT NULL,
    `database_name` VARCHAR(64) NOT NULL,
    `admin_username` VARCHAR(50) NOT NULL,
    `error` VARCHAR(1000) NULL,
    `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `ready_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `school_provisionings_school_id_key`(`school_id`),
    UNIQUE INDEX `school_provisionings_slug_key`(`slug`),
    UNIQUE INDEX `school_provisionings_port_key`(`port`),
    INDEX `school_provisionings_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `school_provisionings` ADD CONSTRAINT `school_provisionings_school_id_fkey` FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
