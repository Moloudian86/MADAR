import bcrypt from "bcryptjs";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";

/**
 * The national code of a parent = his login name (the mobile number keeps working too, so nobody is locked out).
 *
 *  - One national code = one person: it must not belong to another parent, a student or a teacher.
 *  - The password is touched ONLY when the parent has never chosen his own (mustChangePassword is still true): then the first
 *    password becomes the national code (bcrypt hash) and he must change it at the first login.
 *    A parent who already chose his own password keeps it - his account is never reset by this call.
 */
export async function setParentNationalCode(parentId: number, nationalCode: string) {
  return prisma.$transaction(async (tx) => {
    const parent = await tx.parent.findUnique({ where: { id: parentId }, select: { id: true, nationalCode: true, userId: true } });
    if (!parent) throw ApiError.notFound("والد پیدا نشد");

    const [p, s, t] = await Promise.all([
      tx.parent.findUnique({ where: { nationalCode }, select: { id: true } }),
      tx.student.findUnique({ where: { nationalCode }, select: { id: true } }),
      tx.teacher.findUnique({ where: { nationalCode }, select: { id: true } }),
    ]);
    if ((p && p.id !== parent.id) || s || t) throw ApiError.conflict("این کد ملی برای شخص دیگری ثبت شده است");

    await tx.parent.update({ where: { id: parent.id }, data: { nationalCode } });

    let passwordSetToNationalCode = false;
    if (parent.userId) {
      const user = await tx.user.findUnique({ where: { id: parent.userId }, select: { mustChangePassword: true } });
      if (user?.mustChangePassword) {
        await tx.user.update({ where: { id: parent.userId }, data: { passwordHash: await bcrypt.hash(nationalCode, 10) } });
        passwordSetToNationalCode = true;
      }
    }
    return { id: parent.id, nationalCode, hasAccount: parent.userId !== null, passwordSetToNationalCode };
  });
}
