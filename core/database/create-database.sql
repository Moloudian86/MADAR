-- Creates the (empty) database of a MADAR School installation (the name is yours to choose; it must match DATABASE_URL in backend/.env).
-- Safe to run more than once: "IF NOT EXISTS" means nothing is deleted or replaced.
-- utf8mb4 = full Persian + emoji support.

CREATE DATABASE IF NOT EXISTS madar_school
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
