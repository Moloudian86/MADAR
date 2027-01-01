import { SchoolInstallation } from "@prisma/client";
import { env } from "../../config/env";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { logActivity } from "../activity/activity.service";
import { configVersionOf } from "../connect/connect.core";
import { prismaConnectStore } from "../connect/connect.store";
import { keyFingerprint } from "../connect/protocol";
import { findSchoolOr404 } from "./schools.service";

type Owner = { id: number; displayName: string };
export type ConnectionState = "PENDING_ACTIVATION" | "CONNECTED" | "DISCONNECTED" | "DISABLED";

/** The state the owner sees. Derived, so it is right even if the once-a-minute sweeper has not run yet. */
export function connectionStateOf(inst: Pick<SchoolInstallation, "status" | "disabledAt" | "lastSeenAt" | "activatedAt"> | null, now: Date = new Date(), disconnectAfterSec: number = env.connect.disconnectAfterSec): ConnectionState {
  if (!inst) return "PENDING_ACTIVATION";
  if (inst.disabledAt) return "DISABLED";
  if (inst.status === "DISCONNECTED") return "DISCONNECTED";
  const last = inst.lastSeenAt ?? inst.activatedAt;
  return now.getTime() - last.getTime() > disconnectAfterSec * 1000 ? "DISCONNECTED" : "CONNECTED";
}

/** Technical facts about the installation of a school. Never includes a key (only a short fingerprint of the PUBLIC key) or any secret. */
export async function getInstallation(schoolId: number, now: Date = new Date()) {
  const school = await findSchoolOr404(schoolId);
  const inst = await prisma.schoolInstallation.findUnique({ where: { schoolId } });
  const base = { state: connectionStateOf(inst, now), heartbeatIntervalSec: env.connect.heartbeatIntervalSec, disconnectAfterSec: env.connect.disconnectAfterSec, connectConfigured: !!env.connect.signingPrivateKey };
  if (!inst) return { ...base, installation: null };
  const currentConfigVersion = configVersionOf(await prismaConnectStore.buildConfig(schoolId, now));
  return {
    ...base,
    installation: {
      installationId: inst.installationId, keyFingerprint: keyFingerprint(inst.publicKey), activatedAt: inst.activatedAt, lastSeenAt: inst.lastSeenAt,
      coreVersion: inst.coreVersion, schemaVersion: inst.schemaVersion, appliedConfigVersion: inst.appliedConfigVersion, currentConfigVersion,
      inSync: inst.appliedConfigVersion === currentConfigVersion, disabledAt: inst.disabledAt, disabledReason: inst.disabledReason, schoolName: school.name,
    },
  };
}

async function installationOr404(schoolId: number) {
  const inst = await prisma.schoolInstallation.findUnique({ where: { schoolId } });
  if (!inst) throw ApiError.notFound("برای این مدرسه هنوز نصبی فعال نشده است");
  return inst;
}

/** The owner switches an installation off: Central refuses its heartbeats (it is told "disabled") and sends no settings until it is enabled again. */
export async function disableInstallation(owner: Owner, schoolId: number, reason: string | null) {
  const school = await findSchoolOr404(schoolId);
  const inst = await installationOr404(schoolId);
  if (inst.disabledAt) throw ApiError.conflict("این نصب از قبل غیرفعال است", "ALREADY_DISABLED");
  await prisma.$transaction(async (tx) => {
    await tx.schoolInstallation.update({ where: { id: inst.id }, data: { disabledAt: new Date(), disabledReason: reason?.slice(0, 300) || null } });
    await logActivity(tx, { owner, action: "INSTALLATION_DISABLED", schoolId, summary: `نصب مدرسهٔ «${school.name}» غیرفعال شد`, details: { installationId: inst.installationId, reason } });
  });
  return getInstallation(schoolId);
}

export async function enableInstallation(owner: Owner, schoolId: number) {
  const school = await findSchoolOr404(schoolId);
  const inst = await installationOr404(schoolId);
  if (!inst.disabledAt) throw ApiError.conflict("این نصب غیرفعال نیست", "NOT_DISABLED");
  await prisma.$transaction(async (tx) => {
    // not "connected" until its next heartbeat proves it
    await tx.schoolInstallation.update({ where: { id: inst.id }, data: { disabledAt: null, disabledReason: null, status: "DISCONNECTED" } });
    await logActivity(tx, { owner, action: "INSTALLATION_ENABLED", schoolId, summary: `نصب مدرسهٔ «${school.name}» دوباره فعال شد`, details: { installationId: inst.installationId } });
  });
  return getInstallation(schoolId);
}

/** Forgets the installation of a school (lost key, moved server): its key stops working at once and the school returns to "pending activation". A NEW activation code is needed. */
export async function resetInstallation(owner: Owner, schoolId: number) {
  const school = await findSchoolOr404(schoolId);
  const inst = await installationOr404(schoolId);
  await prisma.$transaction(async (tx) => {
    await tx.schoolInstallation.delete({ where: { id: inst.id } });
    await tx.school.update({ where: { id: schoolId }, data: { installationId: null } });
    await logActivity(tx, { owner, action: "INSTALLATION_RESET", schoolId, summary: `اتصال نصب مدرسهٔ «${school.name}» بازنشانی شد (برای اتصال دوباره کد جدید لازم است)`, details: { installationId: inst.installationId } });
  });
  return getInstallation(schoolId);
}
