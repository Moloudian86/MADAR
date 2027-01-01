import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";

/** Every kind of event that is recorded (the owner's management actions). */
export const ACTIVITY_ACTIONS = [
  "SCHOOL_CREATED", "SCHOOL_UPDATED", "SCHOOL_STATUS_CHANGED",
  "ACTIVATION_CODE_CREATED", "ACTIVATION_CODE_REVOKED",
  "FEATURES_CHANGED", "SUBSCRIPTION_CHANGED",
  // connection to the school installation (Task 5): the first three are written by the installation's own signed requests / the sweeper, the rest by the owner
  "INSTALLATION_ACTIVATED", "INSTALLATION_CONNECTED", "INSTALLATION_DISCONNECTED",
  "INSTALLATION_DISABLED", "INSTALLATION_ENABLED", "INSTALLATION_RESET",
  // automatic installation creation (Task 6.3)
  "PROVISIONING_STARTED", "PROVISIONING_READY", "PROVISIONING_FAILED",
] as const;
export type ActivityAction = (typeof ACTIVITY_ACTIONS)[number];

/** Keys that must never reach the log, whatever a caller passes by mistake. */
const SECRET_KEY = /(password|passwd|secret|token|pepper|hash|rawcode|^code$|authorization|cookie)/i;

/** Copies plain values only and drops anything that looks like a secret. */
export function safeDetails(input: unknown, depth = 0): Prisma.InputJsonValue | undefined {
  if (input === null || input === undefined) return undefined;
  if (typeof input === "string") return input.slice(0, 300);
  if (typeof input === "number" || typeof input === "boolean") return input;
  if (input instanceof Date) return input.toISOString();
  if (Array.isArray(input)) return depth > 3 ? undefined : (input.slice(0, 60).map((v) => safeDetails(v, depth + 1) ?? null) as Prisma.InputJsonArray);
  if (typeof input === "object") {
    if (depth > 3) return undefined;
    const out: Record<string, Prisma.InputJsonValue | null> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SECRET_KEY.test(k)) continue;
      out[k] = safeDetails(v, depth + 1) ?? null;
    }
    return out as Prisma.InputJsonObject;
  }
  return undefined;
}

export interface LogInput {
  owner: { id: number; displayName: string };
  action: ActivityAction;
  schoolId?: number | null;
  summary: string;
  details?: unknown;
}

/** Writes one event. Pass the transaction client so the event is saved (or not) together with the change it describes. */
export async function logActivity(db: Prisma.TransactionClient | typeof prisma, e: LogInput) {
  await db.activityLog.create({
    data: { ownerUserId: e.owner.id, actorName: e.owner.displayName.slice(0, 100), action: e.action, schoolId: e.schoolId ?? null, summary: e.summary.slice(0, 400), details: safeDetails(e.details) },
  });
}

/** An event that is not caused by an owner click (an installation activated / came back / went silent). Same safety rules: no secret, no code. */
export async function logSystemEvent(db: Prisma.TransactionClient | typeof prisma, e: { action: ActivityAction; schoolId: number; summary: string; details?: unknown }) {
  await db.activityLog.create({ data: { ownerUserId: null, actorName: "نصب مدرسه", action: e.action, schoolId: e.schoolId, summary: e.summary.slice(0, 400), details: safeDetails(e.details) } });
}
