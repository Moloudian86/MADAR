import { randomBytes } from "crypto";
import { PrismaClient, SchoolProvisioning } from "@prisma/client";
import { z } from "zod";
import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { logActivity } from "../activity/activity.service";
import { publicKeyOf } from "../connect/protocol";
import { createCode, listCodes, revokeCode } from "../schools/activationCodes.service";
import { findSchoolOr404 } from "../schools/schools.service";
import { containerLogsTail, docker, dockerOk, inspectContainer } from "./docker";
import { allocatePort, isSafeSqlIdentifier, provisioningNames, sanitizeError } from "./names";

/**
 * Task 6.3 — automatic installation creation (local Docker mode).
 *
 * One click in Central creates a fully isolated school site:
 *   own MySQL database + user, own secrets, own data volume, own Core container on its own port,
 *   migrations (container entrypoint), school record, first admin (temporary password shown ONCE),
 *   activation to Central, health check. Status is stored in `school_provisionings`.
 *
 * Safety rules:
 * - Disabled unless PROVISIONING_ENABLED=true (it needs the Docker socket = root-equivalent on the host; local/dev only).
 * - No school secret (DB password, JWT secret, installation private key, admin temporary password) is stored in Central or logged.
 * - On failure the school database and volume are KEPT (never auto-deleted) so a retry reuses them; only the container is recreated.
 * - Docker is called with argument arrays only; SQL identifiers come from names.ts and are regex-checked before use.
 */

type Owner = { id: number; displayName: string };

export const provisionSchema = z
  .object({
    slug: z.string().trim().regex(/^[a-z][a-z0-9-]{1,30}[a-z0-9]$/, "نامک (slug) باید ۳ تا ۳۲ نویسهٔ لاتین کوچک، عدد یا خط تیره باشد و با حرف شروع شود"),
    adminFirstName: z.string().trim().min(1, "نام مدیر لازم است").max(60),
    adminLastName: z.string().trim().min(1, "نام خانوادگی مدیر لازم است").max(60),
    adminUsername: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,49}$/, "نام کاربری مدیر باید ۳ تا ۵۰ نویسهٔ لاتین باشد"),
    adminPhone: z.string().trim().max(30).optional(),
  })
  .strict()
  .refine((v) => !v.slug.includes("--"), { message: "نامک نمی‌تواند دو خط تیرهٔ پشت سر هم داشته باشد", path: ["slug"] });

const dto = (p: SchoolProvisioning) => ({
  id: p.id, schoolId: p.schoolId, slug: p.slug, status: p.status, port: p.port, url: p.url,
  containerName: p.containerName, databaseName: p.databaseName, adminUsername: p.adminUsername,
  error: p.error, startedAt: p.startedAt, readyAt: p.readyAt, createdAt: p.createdAt, updatedAt: p.updatedAt,
});

export async function getProvisioning(schoolId: number) {
  await findSchoolOr404(schoolId);
  const row = await prisma.schoolProvisioning.findUnique({ where: { schoolId } });
  return { enabled: env.provisioning.enabled, provisioning: row ? dto(row) : null };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const newSecret = () => randomBytes(36).toString("base64url");

/** Creates (or reuses) THIS school's database and user. The user can touch only its own database. */
async function ensureDatabase(names: ReturnType<typeof provisioningNames>, dbPassword: string) {
  if (!isSafeSqlIdentifier(names.databaseName) || !isSafeSqlIdentifier(names.databaseUser)) throw new Error("unsafe database identifier");
  // Generated passwords are base64url (no quote/backslash), but escape anyway: this value goes into a SQL string literal.
  const pw = dbPassword.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const admin = new PrismaClient({ datasources: { db: { url: env.provisioning.mysqlAdminUrl } } });
  try {
    await admin.$executeRawUnsafe(`CREATE DATABASE IF NOT EXISTS \`${names.databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await admin.$executeRawUnsafe(`CREATE USER IF NOT EXISTS '${names.databaseUser}'@'%' IDENTIFIED BY '${pw}'`);
    // A retry generates a fresh password; the recreated container gets it in its env, so resetting it here is safe.
    await admin.$executeRawUnsafe(`ALTER USER '${names.databaseUser}'@'%' IDENTIFIED BY '${pw}'`);
    await admin.$executeRawUnsafe(`GRANT ALL PRIVILEGES ON \`${names.databaseName}\`.* TO '${names.databaseUser}'@'%'`);
    await admin.$executeRawUnsafe(`FLUSH PRIVILEGES`);
  } finally {
    await admin.$disconnect();
  }
}

/** Waits until the school container answers its health endpoint on the Docker network. */
async function waitHealthy(containerName: string, timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < deadline) {
    const info = await inspectContainer(containerName);
    if (!info.exists) throw new Error("school container disappeared while starting");
    if (!info.running) {
      last = await containerLogsTail(containerName);
      throw new Error(`school container stopped while starting. Last log lines: ${last}`);
    }
    try {
      const res = await fetch(`http://${containerName}:5000/api/v1/health`, { signal: AbortSignal.timeout(5_000) });
      if (res.ok) return;
      last = `health answered ${res.status}`;
    } catch (e) {
      last = e instanceof Error ? e.message : "health check failed";
    }
    await sleep(2_000);
  }
  throw new Error(`school site did not become healthy in time (${last}). Last log lines: ${await containerLogsTail(containerName)}`);
}

export async function provisionSchool(owner: Owner, schoolId: number, input: unknown) {
  const v = provisionSchema.parse(input ?? {});
  const cfg = env.provisioning;
  if (!cfg.enabled) throw new ApiError(503, "ساخت خودکار نصب فعال نیست (PROVISIONING_ENABLED=true لازم است؛ فقط برای اجرای محلی با Docker)", "PROVISIONING_DISABLED");
  if (!cfg.mysqlAdminUrl) throw new ApiError(503, "اتصال مدیر MySQL برای ساخت دیتابیس مدرسه تنظیم نشده است (PROVISIONING_MYSQL_ADMIN_URL)", "PROVISIONING_NOT_CONFIGURED");
  if (!env.connect.signingPrivateKey) throw new ApiError(503, "کلید اتصال Central تنظیم نشده است (CENTRAL_SIGNING_PRIVATE_KEY)؛ بدون آن نصب نمی‌تواند فعال شود", "CONNECT_NOT_CONFIGURED");
  const school = await findSchoolOr404(schoolId);
  if (school.status === "INACTIVE") throw ApiError.conflict("برای مدرسهٔ غیرفعال نمی‌توان نصب ساخت", "SCHOOL_INACTIVE");
  const names = provisioningNames(schoolId, v.slug);

  // Claim the provisioning row atomically: one school = one installation, one slug = one school, one port = one school.
  const claimed = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM schools WHERE id = ${schoolId} FOR UPDATE`;
    const existing = await tx.schoolProvisioning.findUnique({ where: { schoolId } });
    // READY may be provisioned again = rebuild the container from the current Core image
    // (upgrade path). Database, volume and admin are preserved; only the container is recreated.
    if (existing?.status === "PROVISIONING" && Date.now() - existing.startedAt.getTime() < 30 * 60_000)
      throw ApiError.conflict("ساخت نصب این مدرسه همین حالا در حال انجام است؛ کمی صبر کنید", "PROVISIONING_IN_PROGRESS");
    if (existing && existing.slug !== v.slug)
      throw ApiError.conflict(`این مدرسه قبلاً با نامک «${existing.slug}» شروع شده است؛ برای تلاش دوباره همان نامک را بفرستید تا دیتابیس و فایل‌هایش حفظ شود`, "SLUG_MISMATCH");
    const slugOwner = await tx.schoolProvisioning.findUnique({ where: { slug: v.slug } });
    if (slugOwner && slugOwner.schoolId !== schoolId) throw ApiError.conflict("این نامک برای مدرسهٔ دیگری استفاده شده است", "SLUG_TAKEN");
    const usedPorts = (await tx.schoolProvisioning.findMany({ select: { port: true, schoolId: true } })).filter((r) => r.schoolId !== schoolId).map((r) => r.port);
    const port = existing?.port ?? allocatePort(usedPorts, cfg.portStart, cfg.portEnd);
    const data = {
      slug: v.slug, status: "PROVISIONING" as const, port, url: `http://${cfg.publicHost}:${port}`,
      containerName: names.containerName, databaseName: names.databaseName, adminUsername: v.adminUsername,
      error: null, startedAt: new Date(), readyAt: null,
    };
    const row = existing
      ? await tx.schoolProvisioning.update({ where: { id: existing.id }, data })
      : await tx.schoolProvisioning.create({ data: { schoolId, ...data } });
    await logActivity(tx, { owner, action: "PROVISIONING_STARTED", schoolId, summary: `ساخت خودکار نصب مدرسهٔ «${school.name}» شروع شد (${v.slug})`, details: { slug: v.slug, port } });
    return { row, alreadyReady: false as const };
  });
  if (claimed.alreadyReady) return { ...dto(claimed.row), temporaryPassword: null, adminAlreadyExisted: true, alreadyReady: true };

  const row = claimed.row;
  // Rebuild/upgrade: reuse the existing container's secrets so school users stay
  // logged in and the database password does not rotate. Secrets are read from
  // the school's own container only and are never stored in Central.
  const previous = await inspectContainer(names.containerName);
  const previousDbPassword = (() => {
    try { return previous.env.DATABASE_URL ? decodeURIComponent(new URL(previous.env.DATABASE_URL).password) : ""; } catch { return ""; }
  })();
  const reuse = previous.exists && previous.labels["madar.school-id"] === String(schoolId);
  const dbPassword = reuse && previousDbPassword ? previousDbPassword : newSecret();
  const jwtSecret = reuse && previous.env.JWT_SECRET ? previous.env.JWT_SECRET : newSecret();
  let activationCode: string | null = null;
  let temporaryPassword: string | null = null;
  let adminAlreadyExisted = false;
  let step = "ساخت دیتابیس مدرسه";
  try {
    await ensureDatabase(names, dbPassword);

    step = "ساخت کانتینر مدرسه";
    const existingContainer = await inspectContainer(names.containerName);
    if (existingContainer.exists) {
      // Only ever remove a container that is provably ours (same school id label).
      if (existingContainer.labels["madar.school-id"] !== String(schoolId))
        throw new Error(`a Docker container named ${names.containerName} already exists and does not belong to this school`);
      await dockerOk(["rm", "-f", names.containerName], "remove old school container", 60_000);
    }
    await dockerOk(["volume", "create", names.volumeName], "create school data volume", 30_000);
    const databaseUrl = `mysql://${names.databaseUser}:${dbPassword}@mysql:3306/${names.databaseName}`;
    await dockerOk([
      "run", "-d",
      "--name", names.containerName,
      "--network", cfg.network,
      "--restart", "unless-stopped",
      "--label", `madar.school-id=${schoolId}`,
      "--label", `madar.slug=${v.slug}`,
      "-p", `127.0.0.1:${row.port}:5000`,
      "-v", `${names.volumeName}:/data`,
      "-e", "NODE_ENV=production",
      "-e", "PORT=5000",
      "-e", `DATABASE_URL=${databaseUrl}`,
      "-e", `JWT_SECRET=${jwtSecret}`,
      "-e", `CLIENT_URL=http://${cfg.publicHost}:${row.port}`,
      "-e", `AUTH_COOKIE_NAME=${names.cookieName}`,
      "-e", "UPLOADS_DIR=/data/uploads",
      "-e", "PRIVATE_UPLOADS_DIR=/data/private-uploads",
      "-e", "FRONTEND_DIST=/app/frontend/dist",
      // Local Docker only: Central is on the private container network; messages stay Ed25519-signed.
      "-e", "MADAR_ALLOW_HTTP_CENTRAL=true",
      cfg.coreImage,
    ], "start school container", 120_000);

    step = "راه‌اندازی سایت مدرسه (Migration و شروع سرور)";
    await waitHealthy(names.containerName);

    step = "ثبت اطلاعات اولیهٔ مدرسه";
    const initArgs = ["exec", names.containerName, "npm", "run", "init:school", "--", "--name", school.name];
    if (school.shortName) initArgs.push("--short-name", school.shortName);
    if (school.schoolType) initArgs.push("--type", school.schoolType);
    if (school.primaryColor) initArgs.push("--primary", school.primaryColor);
    if (school.accentColor) initArgs.push("--accent", school.accentColor);
    await dockerOk(initArgs, "initialise school record", 120_000);

    step = "ساخت مدیر اولیهٔ مدرسه";
    const adminArgs = ["exec", names.containerName, "npm", "run", "admin:provision", "--",
      "--first-name", v.adminFirstName, "--last-name", v.adminLastName, "--username", v.adminUsername, "--json"];
    if (v.adminPhone) adminArgs.push("--phone", v.adminPhone);
    const adminRun = await docker(adminArgs, 120_000);
    const jsonLine = adminRun.stdout.trim().split(/\r?\n/).filter(Boolean).pop() ?? "";
    let adminJson: { created?: boolean; temporaryPassword?: string; message?: string } = {};
    try { adminJson = JSON.parse(jsonLine); } catch { /* handled below */ }
    if (adminRun.code === 0 && adminJson.created && adminJson.temporaryPassword) temporaryPassword = adminJson.temporaryPassword;
    else if (adminRun.code === 3) adminAlreadyExisted = true; // retry after the admin was already created: no new password exists
    else throw new Error(`creating the first admin failed: ${adminJson.message ?? (adminRun.stderr || adminRun.stdout).trim().split(/\r?\n/).slice(-2).join(" ")}`);

    step = "فعال‌سازی اتصال مدرسه به Central";
    const installation = await prisma.schoolInstallation.findUnique({ where: { schoolId } });
    if (!installation) {
      // A leftover config file without an installation row is an orphan key (e.g. after a reset): remove it before activating.
      await docker(["exec", names.containerName, "rm", "-f", "/data/config/central.env"], 30_000);
      for (const c of await listCodes(schoolId)) if (c.status === "ACTIVE") await revokeCode(owner, c.id);
      activationCode = (await createCode(owner, schoolId, { expiresInDays: 1 })).code;
      const centralPublicKey = publicKeyOf(env.connect.signingPrivateKey);
      await dockerOk(["exec", names.containerName, "npm", "run", "central", "--", "activate",
        "--url", cfg.centralInternalUrl, "--central-key", centralPublicKey, "--code", activationCode,
        "--write-env", "/data/config/central.env"], "activate school installation", 120_000);
      activationCode = null; // consumed
      await dockerOk(["restart", names.containerName], "restart school container after activation", 120_000);
      await waitHealthy(names.containerName);
    }

    step = "بررسی نهایی اتصال";
    const connected = await prisma.schoolInstallation.findUnique({ where: { schoolId } });
    if (!connected) throw new Error("activation finished but Central has no installation record for this school");

    const ready = await prisma.$transaction(async (tx) => {
      const r = await tx.schoolProvisioning.update({ where: { id: row.id }, data: { status: "READY", error: null, readyAt: new Date() } });
      await logActivity(tx, { owner, action: "PROVISIONING_READY", schoolId, summary: `نصب مدرسهٔ «${school.name}» ساخته و آماده شد (${row.url})`, details: { slug: v.slug, port: row.port, url: row.url } });
      return r;
    });
    return { ...dto(ready), temporaryPassword, adminAlreadyExisted, alreadyReady: false };
  } catch (e) {
    const message = sanitizeError(`${step}: ${e instanceof Error ? e.message : "خطای نامشخص"}`, [dbPassword, jwtSecret, activationCode, temporaryPassword]);
    await prisma.$transaction(async (tx) => {
      await tx.schoolProvisioning.update({ where: { id: row.id }, data: { status: "FAILED", error: message } });
      await logActivity(tx, { owner, action: "PROVISIONING_FAILED", schoolId, summary: `ساخت نصب مدرسهٔ «${school.name}» ناموفق بود؛ دیتابیس و فایل‌ها حفظ شدند و تلاش دوباره ممکن است`, details: { slug: v.slug, step } });
    }).catch(() => undefined);
    throw new ApiError(502, `ساخت نصب ناموفق بود (${message}). دیتابیس و فایل‌های مدرسه حذف نشده‌اند؛ مشکل را رفع کنید و دوباره تلاش کنید.`, "PROVISIONING_FAILED");
  }
}
