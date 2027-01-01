-- School brand (display identity of THIS installation). ADDITIVE ONLY: three new OPTIONAL columns on school_info.
-- No existing column, table or index is changed or deleted, and no existing value is overwritten; NULL means "not set" and the code then uses safe defaults.
ALTER TABLE `school_info`
  ADD COLUMN `short_name` VARCHAR(100) NULL,
  ADD COLUMN `school_type` VARCHAR(100) NULL,
  ADD COLUMN `logo_url` VARCHAR(500) NULL;

-- Keeps the existing Farhang installation looking exactly as before: it only FILLS the two new, still-empty columns,
-- and only on rows whose name is "مدرسه فرهنگ" (the database comparison ignores spaces at the end). Any other row is left
-- untouched and simply shows its own full name. Running this UPDATE again changes nothing.
UPDATE `school_info`
   SET `short_name` = 'فرهنگ', `school_type` = 'دبستان پسرانه'
 WHERE `name` = 'مدرسه فرهنگ' AND `short_name` IS NULL AND `school_type` IS NULL;
