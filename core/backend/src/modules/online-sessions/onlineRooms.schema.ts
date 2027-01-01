import { z } from "zod";
import { paginationQuery } from "../../utils/pagination";
import { accessNoteSchema, idField, joinUrlSchema, platformLabelSchema, platformSchema } from "./onlineSessions.schema";

const roomTitle = z.string({ required_error: "عنوان اتاق را وارد کنید" }).trim().min(2, "عنوان اتاق خیلی کوتاه است").max(200, "عنوان اتاق حداکثر ۲۰۰ نویسه است");

/** The numeric room id from Skyroom's getRooms; null disconnects the room (the manual link is used again). */
const skyroomRoomIdSchema = z.number({ invalid_type_error: "شناسهٔ اتاق اسکای‌روم باید عدد باشد" }).int("شناسهٔ اتاق اسکای‌روم باید عدد صحیح باشد").positive("شناسهٔ اتاق اسکای‌روم نامعتبر است");

/**
 * Register the fixed room of a class. The admin first creates the room by hand on the provider's site (Skyroom, Fanotech, ...)
 * and records its link here once. One ACTIVE room per (class, platform): a second one is refused.
 */
export const createOnlineRoomSchema = z
  .object({
    classId: idField("کلاس"),
    platform: platformSchema,
    platformLabel: platformLabelSchema.nullable().optional(),
    title: roomTitle,
    joinUrl: joinUrlSchema,
    accessNote: accessNoteSchema.optional(),
    skyroomRoomId: skyroomRoomIdSchema.nullable().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.platform === "OTHER" && !v.platformLabel) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["platformLabel"], message: "برای بستر «سایر» نام بستر را وارد کنید" });
  });

/** Edit. The class and the platform of a room never change (create another room instead); switching on / off has its own URLs. */
export const updateOnlineRoomSchema = z
  .object({
    title: roomTitle.optional(),
    joinUrl: joinUrlSchema.optional(),
    accessNote: accessNoteSchema.optional(),
    platformLabel: platformLabelSchema.nullable().optional(),
    skyroomRoomId: skyroomRoomIdSchema.nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "هیچ تغییری ارسال نشده است" });

/** Switching a room off while it still has sessions to come needs an explicit confirmation. */
export const deactivateOnlineRoomSchema = z.object({ confirmUpcoming: z.boolean().optional() }).strict();

const bool = z.enum(["true", "false"]).transform((v) => v === "true");

export const listOnlineRoomsQuery = paginationQuery.extend({
  classId: z.coerce.number().int().positive().optional(),
  platform: platformSchema.optional(),
  isActive: bool.optional(),
});
export type ListOnlineRoomsQuery = z.infer<typeof listOnlineRoomsQuery>;

export type CreateOnlineRoomInput = z.infer<typeof createOnlineRoomSchema>;
export type UpdateOnlineRoomInput = z.infer<typeof updateOnlineRoomSchema>;
