import bcrypt from "bcryptjs";
import { Prisma, Role } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { ApiError } from "../../utils/ApiError";
import { isValidEntryYear, normalizeMobile } from "../../utils/identifiers";
import { jalaliYear } from "../../utils/jalaliYear";
import { allocateStudentCode } from "../../utils/studentCode";
import { canChangePassword } from "../../utils/passwordPolicy";
import { generateTempPassword } from "../../utils/tempPassword";

/** What the admin may choose while approving. Both are optional. */
export interface ApprovalOptions {
  /** Put the student into a class right away. The class must be of the same grade as the request. */
  classId?: number | null;
  /** Jalali year of entry for the student code. Default: the class' academic year, otherwise the current Jalali year. */
  entryYear?: number | null;
  adminNote?: string | null;
}

const studentSelect = {
  id: true,
  studentCode: true,
  firstName: true,
  lastName: true,
  gradeLevel: true,
  classId: true,
  class: { select: { name: true } },
} satisfies Prisma.StudentSelect;

type StudentRow = Prisma.StudentGetPayload<{ select: typeof studentSelect }>;

const presentStudent = (s: StudentRow) => ({
  id: s.id,
  studentCode: s.studentCode,
  firstName: s.firstName,
  lastName: s.lastName,
  gradeLevel: s.gradeLevel,
  classId: s.classId,
  className: s.class?.name ?? null,
});

/** What the admin sees about the parent after approving. */
const presentParent = (p: { id: number; firstName: string; lastName: string; phone: string }, isNew: boolean, accountCreated: boolean) => ({
  id: p.id,
  firstName: p.firstName,
  lastName: p.lastName,
  phone: p.phone,
  /** true = this person was not in the system before */
  isNew,
  /** true = a login account was created now (then `parentCredentials` carries the one-time password) */
  accountCreated,
});

/** "حسن رضایی" -> { firstName: "حسن", lastName: "رضایی" }. A single word is taken as the first name; the family name is then the student's. */
function splitParentName(fullName: string, fallbackLastName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1] };
  return { firstName: parts[0] ?? "والد", lastName: fallbackLastName };
}

type Tx = Prisma.TransactionClient;

/** For comparing names: Arabic letters -> Persian, digits and invisible characters out, one space, lower case. */
const normName = (t: string) =>
  t.replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[\u200c\u200b\u200e\u200f\u064b-\u065f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const words = (t: string) => normName(t).split(" ").filter(Boolean);

/**
 * Same family? (used only when the mobile number already belongs to a parent). The number alone does not prove it, so:
 *   1. the parent's name on the request must fit the name of the parent in the system (every word of the shorter name is in the longer one;
 *      "علی" fits "علی رضایی", "رضا رضایی" does not fit "علی رضایی");
 *   2. the student's family name must be the family name of that parent or of one of his children already in the system.
 * (The student's national code is already unique in the system: a second request with a used code is refused before this.)
 * This is a check of the data we have, NOT a proof of kinship: when it fails the admin is told and nothing is created.
 */
function sameFamily(
  parent: { firstName: string; lastName: string },
  childrenLastNames: string[],
  enrollment: { lastName: string; fatherName: string }
) {
  const given = words(enrollment.fatherName);
  const known = words(`${parent.firstName} ${parent.lastName}`);
  const [shorter, longer] = given.length <= known.length ? [given, known] : [known, given];
  const nameFits = shorter.length > 0 && shorter.every((w) => longer.includes(w));
  const family = normName(enrollment.lastName);
  const familyFits = [parent.lastName, ...childrenLastNames].some((l) => normName(l) === family);
  return nameFits && familyFits;
}

export const FAMILY_MISMATCH_MESSAGE = "این شماره والد قبلاً ثبت شده است اما اطلاعات خانوادگی با این درخواست سازگار نیست.";

/**
 * Finds or creates the parent of a student and links them (inside the approval transaction).
 *
 *  - The mobile number is the key. The same number = the same person, even for a second child:
 *    no second Parent row, no second login, NO new password; the existing parent is only linked to the new student.
 *  - A new person gets: User(role PARENT, phone, bcrypt hash of a temporary password, mustChangePassword) + Parent + link.
 *  - A number that belongs to a NON-parent account (admin / teacher) is refused with 409: the approval is rolled back,
 *    so nobody's password or role is touched by accident.
 *  - A number that is not a valid mobile (e.g. a landline) cannot be a login name: the student is still approved,
 *    the admin gets a warning and no parent account is created.
 */
async function linkParent(tx: Tx, enrollment: { firstName: string; lastName: string; fatherName: string; parentPhone: string; parentNationalCode?: string | null; address: string }, studentId: number, temp: { password: string; hash: string }) {
  const phone = normalizeMobile(enrollment.parentPhone);
  if (!phone) {
    return { parent: null, credentials: null, warning: "شمارهٔ والد یک موبایل معتبر نیست؛ حساب والد ساخته نشد. شمارهٔ درست را بعداً ثبت کنید." };
  }
  const name = splitParentName(enrollment.fatherName, enrollment.lastName);

  let parent = await tx.parent.findUnique({ where: { phone }, select: { id: true, userId: true, firstName: true, lastName: true, phone: true, nationalCode: true } });
  const isNew = !parent;
  if (parent) {
    const kids = await tx.parentStudent.findMany({ where: { parentId: parent.id }, select: { student: { select: { lastName: true } } } });
    if (!sameFamily(parent, kids.map((k) => k.student.lastName), enrollment)) throw ApiError.conflict(FAMILY_MISMATCH_MESSAGE); // rolls the whole approval back
  }
  let userId = parent?.userId ?? null;
  let credentials: { username?: string; phone: string; temporaryPassword: string } | null = null;
  let warning: string | null = null;

  // The parent's national code = his login name and first password. Used only when it belongs to nobody else (parent, student, teacher);
  // otherwise the parent still gets an account and logs in with the mobile number, and the admin is told.
  let nationalCode: string | null = null;
  const wanted = enrollment.parentNationalCode ?? null;
  if (wanted && (!parent || !parent.nationalCode)) {
    const [p, s, t] = await Promise.all([
      tx.parent.findUnique({ where: { nationalCode: wanted }, select: { id: true } }),
      tx.student.findUnique({ where: { nationalCode: wanted }, select: { id: true } }),
      tx.teacher.findUnique({ where: { nationalCode: wanted }, select: { id: true } }),
    ]);
    if ((p && p.id !== parent?.id) || s || t) warning = "کد ملی والد برای شخص دیگری ثبت شده است؛ والد با شمارهٔ موبایل وارد می‌شود. کد ملی درست را از بخش والدین ثبت کنید.";
    else nationalCode = wanted;
  }

  if (!userId) {
    const existingUser = await tx.user.findUnique({ where: { phone }, select: { id: true, role: true } });
    if (existingUser) {
      if (existingUser.role !== Role.PARENT) {
        throw ApiError.conflict("این شماره موبایل برای حساب دیگری (مدیر یا معلم) استفاده شده است؛ ابتدا شمارهٔ والد را اصلاح کنید");
      }
      userId = existingUser.id; // an account that already exists: its password is NOT touched
    } else {
      const firstPassword = nationalCode ? { password: nationalCode, hash: await bcrypt.hash(nationalCode, 10) } : temp; // first password = national code (stored hashed)
      const user = await tx.user.create({
        data: { phone, passwordHash: firstPassword.hash, role: Role.PARENT, firstName: name.firstName, lastName: name.lastName, mustChangePassword: canChangePassword(Role.PARENT) },
        select: { id: true },
      });
      userId = user.id;
      credentials = { ...(nationalCode ? { username: nationalCode } : {}), phone, temporaryPassword: firstPassword.password };
    }
  }

  if (!parent) {
    parent = await tx.parent.create({
      data: { userId, firstName: name.firstName, lastName: name.lastName, phone, nationalCode, address: enrollment.address },
      select: { id: true, userId: true, firstName: true, lastName: true, phone: true, nationalCode: true },
    });
  } else if (!parent.userId) {
    await tx.parent.update({ where: { id: parent.id }, data: { userId } });
  }
  // An existing parent who has no national code yet gets it now. His password is touched only if he never chose his own.
  if (nationalCode && parent.id && !parent.nationalCode && !isNew) {
    await tx.parent.update({ where: { id: parent.id }, data: { nationalCode } });
    const u = userId ? await tx.user.findUnique({ where: { id: userId }, select: { mustChangePassword: true } }) : null;
    if (u?.mustChangePassword) await tx.user.update({ where: { id: userId! }, data: { passwordHash: await bcrypt.hash(nationalCode, 10) } });
  }

  const link = await tx.parentStudent.findUnique({ where: { parentId_studentId: { parentId: parent.id, studentId } } });
  if (!link) await tx.parentStudent.create({ data: { parentId: parent.id, studentId, relationship: "FATHER" } });

  return { parent: presentParent(parent, isNew, credentials !== null), credentials, warning };
}

const MAX_ATTEMPTS = 4;
/** Thrown inside the transaction to roll back and read everything again. */
class RetrySignal extends Error {}
const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/** "1405-1406" -> 1405 (null when the text is not like that). */
const yearOfAcademicYear = (text: string) => {
  const m = /^(\d{4})/.exec(text);
  return m ? Number(m[1]) : null;
};

/**
 * APPROVE an enrollment request. Everything below happens in ONE database transaction:
 *
 *   1. the student's login (User, role STUDENT, no phone: the student logs in with his student code)
 *   2. the Student row, with a new permanent student code, linked to that User
 *   3. the enrollment becomes APPROVED
 *
 * If ANY step fails, the whole transaction is rolled back: no half-created user, no student without a code,
 * and the enrollment is NOT left as APPROVED.
 *
 * Safe to call twice (or from two browsers at once): a student with the same national code can exist only once
 * (unique index), so the second call finds the first student and answers `alreadyApproved: true`
 * without creating anything. Enrollments that were approved by the OLD buggy flow (status changed, no student) are repaired:
 * the student is created now and the status stays APPROVED.
 *
 * The same transaction also finds or creates the PARENT (by mobile number) and links him to the student (see linkParent).
 *
 * The temporary password is returned only when a NEW account was created, and only in this response.
 * The database stores just its bcrypt hash.
 */
export async function approveEnrollment(id: number, options: ApprovalOptions = {}) {
  // Slow work first, outside the transaction, so the transaction stays short.
  // The student's first password is his national code (he must change it at the first login); only its bcrypt hash is stored.
  const pre = await prisma.enrollment.findUnique({ where: { id }, select: { nationalCode: true } });
  if (!pre) throw ApiError.notFound("درخواست ثبت‌نام پیدا نشد");
  const temporaryPassword = pre.nationalCode;
  const passwordHash = await bcrypt.hash(temporaryPassword, 10);
  // A separate password for the parent (used only if a NEW parent account has to be created).
  const parentTemp = { password: generateTempPassword(), hash: "" };
  parentTemp.hash = await bcrypt.hash(parentTemp.password, 10);

  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const enrollment = await tx.enrollment.findUnique({ where: { id } });
          if (!enrollment) throw ApiError.notFound("درخواست ثبت‌نام پیدا نشد");

          const existing = await tx.student.findUnique({ where: { nationalCode: enrollment.nationalCode }, select: studentSelect });
          if (existing) {
            if (enrollment.status !== "APPROVED") {
              // Maybe another admin approved this very request a moment ago (we read the old status): look again once.
              if (attempt < MAX_ATTEMPTS) throw new RetrySignal();
              throw ApiError.conflict("دانش‌آموزی با این کد ملی قبلاً در سامانه ثبت شده است؛ تأیید این درخواست ممکن نیست");
            }
            // Already done. Nothing new for the student. Only a student that has NO parent yet (approved before parents
            // were created) gets his parent now; a student that already has one is left completely alone.
            const hasParent = (await tx.parentStudent.count({ where: { studentId: existing.id } })) > 0;
            const repaired = hasParent ? null : await linkParent(tx, enrollment, existing.id, parentTemp);
            return {
              enrollment,
              approval: {
                alreadyApproved: true,
                student: presentStudent(existing),
                credentials: null,
                parent: repaired?.parent ?? null,
                parentCredentials: repaired?.credentials ?? null,
                parentWarning: repaired?.warning ?? null,
              },
            };
          }

          let cls: { id: number; gradeLevel: number; academicYear: string } | null = null;
          if (options.classId) {
            cls = await tx.schoolClass.findUnique({ where: { id: options.classId }, select: { id: true, gradeLevel: true, academicYear: true } });
            if (!cls) throw ApiError.badRequest("کلاس انتخاب‌شده وجود ندارد");
            if (cls.gradeLevel !== enrollment.gradeLevel) throw ApiError.badRequest("پایهٔ کلاس با پایهٔ درخواست‌شده یکی نیست");
          }

          const entryYear = options.entryYear ?? (cls ? yearOfAcademicYear(cls.academicYear) : null) ?? jalaliYear();
          if (!isValidEntryYear(entryYear)) throw ApiError.badRequest("سال ورود نامعتبر است");

          // The student enters the school in the grade written on the request.
          const code = await allocateStudentCode(tx, entryYear, enrollment.gradeLevel);

          const user = await tx.user.create({
            // mustChangePassword: the password below is temporary; the student must choose his own at the first login.
            data: { passwordHash, role: Role.STUDENT, firstName: enrollment.firstName, lastName: enrollment.lastName, mustChangePassword: canChangePassword(Role.STUDENT) },
          });

          const student = await tx.student.create({
            data: {
              userId: user.id,
              firstName: enrollment.firstName,
              lastName: enrollment.lastName,
              nationalCode: enrollment.nationalCode,
              birthDate: enrollment.birthDate,
              gradeLevel: enrollment.gradeLevel,
              fatherName: enrollment.fatherName,
              classId: cls?.id ?? null,
              isActive: true,
              ...code,
            },
            select: studentSelect,
          });

          const linked = await linkParent(tx, enrollment, student.id, parentTemp);

          const approved = await tx.enrollment.update({
            where: { id },
            data: { status: "APPROVED", ...(options.adminNote !== undefined ? { adminNote: options.adminNote } : {}) },
          });

          return {
            enrollment: approved,
            approval: { alreadyApproved: false, student: presentStudent(student), credentials: { username: enrollment.nationalCode, studentCode: student.studentCode, temporaryPassword },
              parent: linked.parent,
              parentCredentials: linked.credentials,
              parentWarning: linked.warning,
            },
          };
        },
        { maxWait: 5000, timeout: 15000 }
      );
    } catch (err) {
      // Two approvals at the same moment (or the same code computed twice): the database refused the duplicate and
      // rolled everything back. Try again; the second round sees the committed result.
      if (err instanceof RetrySignal) {
        await new Promise((r) => setTimeout(r, 25 * attempt)); // let the other approval finish
        continue;
      }
      if (isUniqueViolation(err)) {
        if (attempt < MAX_ATTEMPTS) continue;
        throw ApiError.conflict("چند درخواست هم‌زمان ثبت شد. چند لحظه بعد دوباره تلاش کنید");
      }
      throw err;
    }
  }
}
