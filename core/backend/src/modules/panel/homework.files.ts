import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";
import { NextFunction, Request, Response } from "express";
import multer from "multer";
import { env } from "../../config/env";
import { ApiError } from "../../utils/ApiError";

/**
 * Private files of the homework system (the teacher's attachment and the students' answers).
 * Same tools as the news / event picture upload (multer, random disk names, a size limit, a type list), but:
 *   - the files live in env.privateUploadsDir, which is NOT served as static files (the public /uploads folder is);
 *   - PDF is accepted too;
 *   - the content is checked (the first bytes must really be a PDF / JPEG / PNG / WebP), not only the name the browser sent.
 */

export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB (a scanned page of homework is bigger than a news picture)
const EXT: Record<string, string> = { "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
export const ALLOWED_TEXT = "فقط فایل PDF یا تصویر (JPG، PNG، WebP) مجاز است";

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      fs.mkdirSync(env.privateUploadsDir, { recursive: true });
      cb(null, env.privateUploadsDir);
    },
    filename: (_req, file, cb) => cb(null, `${randomUUID()}${EXT[file.mimetype] ?? ".bin"}`),
  }),
  limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 5, fieldSize: 4000 },
  fileFilter: (_req, file, cb) => (EXT[file.mimetype] ? cb(null, true) : cb(ApiError.badRequest(ALLOWED_TEXT))),
});

/** The kind of file the first bytes show, or null. */
function sniff(buf: Buffer): string | null {
  if (buf.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export interface StoredFile { storedFile: string; fileName: string; mime: string; size: number }

/** multer + the content check. After this middleware `req.stored` is the saved file (or undefined when no file was sent). */
export function receiveFile(field: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    upload.single(field)(req, res, (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError) {
          return next(ApiError.badRequest(err.code === "LIMIT_FILE_SIZE" ? `حجم فایل نباید بیشتر از ${MAX_FILE_BYTES / 1024 / 1024} مگابایت باشد` : "آپلود فایل ناموفق بود"));
        }
        return next(err);
      }
      const f = req.file;
      if (!f) return next();
      try {
        const fd = fs.openSync(f.path, "r");
        const head = Buffer.alloc(12);
        fs.readSync(fd, head, 0, 12, 0);
        fs.closeSync(fd);
        if (sniff(head) !== f.mimetype) {
          removeStored(f.filename);
          return next(ApiError.badRequest(ALLOWED_TEXT));
        }
      } catch (e) {
        removeStored(f.filename);
        return next(e);
      }
      // Browsers send the file name as latin1 bytes: turn it back into text, and keep only a harmless name.
      const decoded = Buffer.from(f.originalname, "latin1").toString("utf8");
      const clean = path.basename(decoded.replace(/[\\/\u0000-\u001f]/g, "_")).trim().slice(0, 200) || "file";
      (req as Request & { stored?: StoredFile }).stored = { storedFile: f.filename, fileName: clean, mime: f.mimetype, size: f.size };
      next();
    });
  };
}

export const storedOf = (req: Request) => (req as Request & { stored?: StoredFile }).stored;

/** Delete a file from the private folder (never throws; the name is checked so it cannot leave the folder). */
export function removeStored(name: string | null | undefined) {
  if (!name || name !== path.basename(name)) return;
  try { fs.unlinkSync(path.join(env.privateUploadsDir, name)); } catch { /* already gone */ }
}

/** Send a private file to the browser (shown inline for PDF / images; the type is fixed, so the browser cannot guess another one). */
export function sendStored(res: Response, stored: string | null, name: string | null, mime: string | null) {
  if (!stored || !name || stored !== path.basename(stored)) throw ApiError.notFound("فایلی ثبت نشده است");
  const file = path.join(env.privateUploadsDir, stored);
  if (!fs.existsSync(file)) throw ApiError.notFound("فایل پیدا نشد");
  res.setHeader("Content-Type", mime ?? "application/octet-stream");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.sendFile(file);
}
