-- Homepage statistics: optional prefix and an on/off switch. Additive only: existing rows keep their data
-- (they become active, prefix empty), nothing is dropped or rewritten.
ALTER TABLE `school_statistics`
  ADD COLUMN `prefix` VARCHAR(10) NULL,
  ADD COLUMN `is_active` BOOLEAN NOT NULL DEFAULT true;
