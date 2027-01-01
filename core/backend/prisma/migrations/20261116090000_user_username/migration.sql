-- Optional free login name for the ADMIN. ADDITIVE ONLY: one new nullable column + unique index in `users`. Nothing is changed or deleted;
-- every existing user gets NULL and keeps logging in exactly as before (an existing admin still logs in with his mobile number).
ALTER TABLE `users` ADD COLUMN `username` VARCHAR(50) NULL;
CREATE UNIQUE INDEX `users_username_key` ON `users`(`username`);
