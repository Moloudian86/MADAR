import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { logSystemEvent } from "../activity/activity.service";
import { effectiveStatus } from "../schools/subscriptionStatus";
import { defaultSchoolTexts } from "../schools/defaultTexts";
import { formatDay } from "../../utils/dates";
import type { ActivateFailure, ConnectStore, CoreConfig } from "./connect.core";

/** The real database behind ConnectStore. Central's OWN database only: it never touches a school's database. */
export const prismaConnectStore: ConnectStore = {
  async findInstallation(installationId) {
    const r = await prisma.schoolInstallation.findUnique({ where: { installationId } });
    return r && { schoolId: r.schoolId, installationId: r.installationId, publicKey: r.publicKey, status: r.status, disabledAt: r.disabledAt };
  },

  async codeByHash(hash) {
    const c = await prisma.activationCode.findUnique({ where: { codeHash: hash }, include: { school: { select: { status: true } } } });
    return c && { id: c.id, schoolId: c.schoolId, usedAt: c.usedAt, revokedAt: c.revokedAt, expiresAt: c.expiresAt, schoolStatus: c.school.status };
  },

  async claimNonce(installationId, nonce, now) {
    try {
      await prisma.connectionNonce.create({ data: { installationId, nonce, seenAt: now } });
      return true;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return false;
      throw e;
    }
  },

  async activate(i) {
    return prisma.$transaction(async (tx): Promise<{ ok: true } | { ok: false; reason: ActivateFailure }> => {
      await tx.$queryRaw`SELECT id FROM schools WHERE id = ${i.schoolId} FOR UPDATE`; // two activations of the same school cannot run at once
      const school = await tx.school.findUnique({ where: { id: i.schoolId }, include: { installation: true } });
      if (!school || school.status === "INACTIVE") return { ok: false, reason: "SCHOOL_INACTIVE" };
      if (school.installation) return { ok: false, reason: "ALREADY_ACTIVATED" };
      if (await tx.schoolInstallation.findUnique({ where: { installationId: i.installationId } })) return { ok: false, reason: "INSTALLATION_ID_IN_USE" };
      // the one-time rule: only ONE request can flip an unused, unrevoked, unexpired code to "used"
      const claimed = await tx.activationCode.updateMany({ where: { id: i.codeId, usedAt: null, revokedAt: null, expiresAt: { gt: i.now } }, data: { usedAt: i.now, usedByInstallationId: i.installationId } });
      if (claimed.count !== 1) return { ok: false, reason: "CODE_USED" };
      await tx.schoolInstallation.create({ data: { schoolId: i.schoolId, installationId: i.installationId, publicKey: i.publicKey, status: "CONNECTED", activatedAt: i.now, lastSeenAt: i.now, coreVersion: i.coreVersion, schemaVersion: i.schemaVersion } });
      await tx.school.update({ where: { id: i.schoolId }, data: { installationId: i.installationId, productVersion: i.coreVersion, schemaVersion: i.schemaVersion, lastReportAt: i.now, ...(school.status === "PENDING" ? { status: "ACTIVE" as const } : {}) } });
      return { ok: true };
    });
  },

  async touch(i) {
    const inst = await prisma.schoolInstallation.findUniqueOrThrow({ where: { installationId: i.installationId } });
    await prisma.$transaction([
      prisma.schoolInstallation.update({ where: { id: inst.id }, data: { status: "CONNECTED", lastSeenAt: i.now, coreVersion: i.coreVersion, schemaVersion: i.schemaVersion, appliedConfigVersion: i.appliedConfigVersion } }),
      prisma.school.update({ where: { id: inst.schoolId }, data: { productVersion: i.coreVersion, schemaVersion: i.schemaVersion, lastReportAt: i.now } }),
    ]);
    return { schoolId: inst.schoolId, previousStatus: inst.status };
  },

  async buildConfig(schoolId, now): Promise<CoreConfig> {
    const s = await prisma.school.findUniqueOrThrow({ where: { id: schoolId }, include: { subscription: true, disabledFeatures: true } });
    const disabled = s.disabledFeatures.map((f) => ({ moduleKey: f.moduleKey, role: f.role as string })).sort((a, b) => (a.moduleKey + a.role).localeCompare(b.moduleKey + b.role));
    const d = defaultSchoolTexts(s.name);
    return {
      school: {
        name: s.name, shortName: s.shortName, schoolType: s.schoolType, logoUrl: s.logoUrl,
        slogan: s.slogan || d.slogan, shortIntro: s.shortIntro || d.shortIntro, about: s.about || d.about,
        philosophy: s.philosophy || d.philosophy, storyText: s.storyText || d.storyText,
        address: s.address ?? "", phone: s.phone, email: s.email ?? "",
        workingHours: s.workingHours || d.workingHours,
        principalName: s.principalName, experienceYears: s.experienceYears,
      },
      theme: { primaryColor: s.primaryColor, accentColor: s.accentColor },
      grading: { mode: s.gradingMode as CoreConfig["grading"]["mode"], descriptiveMaxGrade: s.descriptiveMaxGrade },
      features: { disabled },
      subscription: s.subscription ? { status: effectiveStatus(s.subscription, now), planName: s.subscription.planName, startsAt: formatDay(s.subscription.startsAt), endsAt: formatDay(s.subscription.endsAt) } : null,
      license: { schoolStatus: s.status },
    };
  },

  async recordEvent(e) { await logSystemEvent(prisma, e); },

  async markDisconnected(before) {
    const rows = await prisma.schoolInstallation.findMany({
      where: { status: "CONNECTED", disabledAt: null, OR: [{ lastSeenAt: { lt: before } }, { lastSeenAt: null, activatedAt: { lt: before } }] },
    });
    if (!rows.length) return [];
    await prisma.schoolInstallation.updateMany({ where: { id: { in: rows.map((r) => r.id) }, status: "CONNECTED" }, data: { status: "DISCONNECTED" } });
    return rows.map((r) => ({ schoolId: r.schoolId, installationId: r.installationId, lastSeenAt: r.lastSeenAt }));
  },

  async purgeNonces(olderThan) { await prisma.connectionNonce.deleteMany({ where: { seenAt: { lt: olderThan } } }); },
};
