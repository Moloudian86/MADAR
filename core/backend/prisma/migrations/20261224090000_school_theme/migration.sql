-- School theme colours (primary + accent) of THIS installation. ADDITIVE ONLY: two new OPTIONAL columns on school_info.
-- No existing column, table or index is changed or deleted and no existing value is touched. NULL means "not chosen":
-- the code then uses the product defaults (#1E3A8A / #F59E0B), so every installed school (including Farhang) looks exactly as before.
ALTER TABLE `school_info`
  ADD COLUMN `primary_color` VARCHAR(7) NULL,
  ADD COLUMN `accent_color` VARCHAR(7) NULL;
