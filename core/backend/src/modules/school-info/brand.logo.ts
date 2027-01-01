import fs from "fs";
import path from "path";
import { z } from "zod";

/**
 * A school logo may only be a picture WE stored: "/uploads/<random-name>.jpg|png|webp" (exactly what POST /uploads returns).
 * No outside address (http/https/data/javascript) is accepted, so a logo can never load from, or leak visitors to, another site.
 */
export const LOGO_URL_PATTERN = /^\/uploads\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/i;

export const isInternalLogoUrl = (v: unknown): v is string => typeof v === "string" && v.length <= 500 && LOGO_URL_PATTERN.test(v);

/** For PUT /school-info. Text that is not an internal upload path is rejected. */
export const logoUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(isInternalLogoUrl, "لوگو باید تصویری باشد که از همین سامانه بارگذاری شده است (آدرس /uploads/...)");

/** True when the file really exists in the uploads folder (so a logo can never point at a missing picture). */
export const logoFileExists = (url: string, uploadsDir: string): boolean => {
  try {
    return fs.statSync(path.join(uploadsDir, path.basename(url))).isFile();
  } catch {
    return false;
  }
};
