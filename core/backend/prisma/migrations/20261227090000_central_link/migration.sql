-- MADAR School Core, Task 5 (link to MADAR Central). ADDITIVE ONLY: one new table, nothing existing is changed or deleted.
-- It holds the STATE of the link (last report, applied settings version, subscription facts). It holds no secret:
-- the installation's private key and Central's public key live only in backend/.env.
CREATE TABLE `central_link` (
    `id` INTEGER NOT NULL DEFAULT 1,
    `state` VARCHAR(20) NOT NULL DEFAULT 'DISCONNECTED',
    `activated_at` DATETIME(3) NULL,
    `last_attempt_at` DATETIME(3) NULL,
    `last_success_at` DATETIME(3) NULL,
    `last_error_at` DATETIME(3) NULL,
    `last_error_code` VARCHAR(40) NULL,
    `consecutive_failures` INTEGER NOT NULL DEFAULT 0,
    `applied_config_version` VARCHAR(16) NULL,
    `last_sync_at` DATETIME(3) NULL,
    `last_sync_summary` JSON NULL,
    `applied_logo_source` VARCHAR(500) NULL,
    `managed_disabled_features` JSON NULL,
    `subscription_status` VARCHAR(20) NULL,
    `subscription_plan` VARCHAR(100) NULL,
    `subscription_ends_at` DATE NULL,
    `school_status` VARCHAR(20) NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
