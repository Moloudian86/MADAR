import { Prisma } from "@prisma/client";

/**
 * Who may be chosen as a class's homeroom teacher / as the teacher of a timetable lesson?
 *
 * Teacher.isActive means "shown on the PUBLIC website", and a teacher created from the staff page starts hidden there
 * until his public profile is completed. So it must NOT decide who can teach.
 *   - a teacher WITH a login account  -> his account must be active (User.isActive)
 *   - a teacher WITHOUT an account    -> the old rule: Teacher.isActive
 */
export const canTeachWhere: Prisma.TeacherWhereInput = { OR: [{ user: { is: { isActive: true } } }, { userId: null, isActive: true }] };

export const canTeach = (t: { isActive: boolean; user: { isActive: boolean } | null }) => (t.user ? t.user.isActive : t.isActive);
