/**
 * Offline test of "Admin approves an enrollment request -> User + Student + student code".
 * It needs NO database and NO running server: MySQL is replaced by a small in-memory fake that behaves like the
 * real one where it matters (unique indexes -> P2002 errors, and a transaction that UNDOES everything when it fails).
 * The real approval code, the real Express routes and the real login code are used.
 *
 * Run:  npm run approval:test
 *
 * What it can NOT prove: the real MySQL behaviour (locking, real unique-index timing). For that run the real server
 * and follow the manual checklist in docs/ENROLLMENT-APPROVAL.md.
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { Prisma } from "@prisma/client";
import type { AddressInfo } from "net";
const CK = process.env.AUTH_COOKIE_NAME ?? "madar_school_token"; // name of the login cookie (same rule as src/config/env.ts)

let passed = 0;
let failed = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { passed++; console.log(`  ✔ ${name}`); } else { failed++; console.log(`  ✘ ${name}${detail ? "  →  " + detail : ""}`); }
};
const section = (t: string) => console.log(`\n${t}`);

// ---------------------------------------------------------------------------
// Fake database
// ---------------------------------------------------------------------------
type Row = Record<string, any>;
const db = { enrollments: [] as Row[], students: [] as Row[], users: [] as Row[], classes: [] as Row[], parents: [] as Row[], links: [] as Row[] };
const nextId = { enrollment: 1, student: 1, user: 1, parent: 1 };
const fault = { userCreate: false, studentCreate: false, enrollmentUpdate: false, parentCreate: false, linkCreate: false };
type Undo = () => void;
const tick = () => new Promise<void>((r) => setImmediate(r)); // lets two parallel requests interleave, like two browsers

const unique = (target: string[]) =>
  new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test", meta: { target } });

function makeClient(journal?: Undo[]) {
  const undo = (fn: Undo) => journal?.push(fn);
  const withClass = (s: Row) => ({ ...s, class: db.classes.find((c) => c.id === s.classId) ?? null });

  return {
    enrollment: {
      findUnique: async ({ where }: Row) => { await tick(); return db.enrollments.find((e) => e.id === where.id) ?? null; },
      findMany: async ({ where }: Row = {}) => { await tick(); return db.enrollments.filter((e) => !where?.status || e.status === where.status); },
      count: async () => db.enrollments.length,
      update: async ({ where, data }: Row) => {
        await tick();
        if (fault.enrollmentUpdate) throw new Error("simulated failure while saving the enrollment");
        const e = db.enrollments.find((x) => x.id === where.id)!;
        const before = { ...e };
        Object.assign(e, data);
        undo(() => Object.assign(e, before));
        return { ...e };
      },
    },
    student: {
      findUnique: async ({ where }: Row) => { await tick(); const s = db.students.find((x) => x.nationalCode === where.nationalCode); return s ? withClass(s) : null; },
      findMany: async ({ where }: Row) => { await tick(); return db.students.filter((s) => where.nationalCode.in.includes(s.nationalCode)); },
      aggregate: async ({ where }: Row) => {
        await tick();
        const seqs = db.students.filter((s) => s.entryYear === where.entryYear && s.entryGrade === where.entryGrade).map((s) => s.entrySequence);
        return { _max: { entrySequence: seqs.length ? Math.max(...seqs) : null } };
      },
      create: async ({ data }: Row) => {
        await tick();
        if (fault.studentCreate) throw new Error("simulated failure while creating the student");
        if (db.students.some((s) => s.nationalCode === data.nationalCode)) throw unique(["national_code"]);
        if (db.students.some((s) => s.studentCode === data.studentCode)) throw unique(["student_code"]);
        if (db.students.some((s) => s.entryYear === data.entryYear && s.entryGrade === data.entryGrade && s.entrySequence === data.entrySequence)) throw unique(["entry_year", "entry_grade", "entry_sequence"]);
        const row = { id: nextId.student++, createdAt: new Date(), ...data };
        db.students.push(row);
        undo(() => { db.students = db.students.filter((s) => s !== row); });
        return withClass(row);
      },
    },
    user: {
      findUnique: async ({ where, include }: Row) => {
        await tick();
        const u = db.users.find((x) => (where.id !== undefined ? x.id === where.id : x.phone === where.phone));
        if (!u) return null;
        const st = include?.student ? db.students.find((x) => x.userId === u.id) : undefined;
        return include?.student ? { ...u, student: st ? { studentCode: st.studentCode, isActive: st.isActive } : null } : { ...u };
      },
      update: async ({ where, data, include }: Row) => {
        await tick();
        const u = db.users.find((x) => x.id === where.id)!;
        Object.assign(u, data);
        const st = include?.student ? db.students.find((x) => x.userId === u.id) : undefined;
        return { ...u, student: st ? { studentCode: st.studentCode, isActive: st.isActive } : null };
      },
      findFirst: async ({ where }: Row) => {
        // only the shape used by the student login: role STUDENT + student.is.studentCode
        const code = where?.student?.is?.studentCode;
        const st = db.students.find((s) => s.studentCode === code);
        const u = st && db.users.find((x) => x.id === st.userId && x.role === where.role);
        return u ? { ...u, student: { studentCode: st!.studentCode, isActive: st!.isActive } } : null;
      },
      create: async ({ data }: Row) => {
        await tick();
        if (fault.userCreate) throw new Error("simulated failure while creating the user");
        if (data.phone && db.users.some((u) => u.phone === data.phone)) throw unique(["phone"]);
        const row = { id: nextId.user++, isActive: true, phone: null, mustChangePassword: false, passwordChangedAt: null, ...data };
        db.users.push(row);
        undo(() => { db.users = db.users.filter((u) => u !== row); });
        return row;
      },
    },
    parent: {
      findUnique: async ({ where }: Row) => { await tick(); const p = db.parents.find((x) => x.phone === where.phone); return p ? { ...p } : null; },
      create: async ({ data }: Row) => {
        await tick();
        if (fault.parentCreate) throw new Error("simulated failure while creating the parent");
        if (db.parents.some((x) => x.phone === data.phone)) throw unique(["phone"]);
        if (data.userId && db.parents.some((x) => x.userId === data.userId)) throw unique(["user_id"]);
        const row = { id: nextId.parent++, ...data };
        db.parents.push(row);
        undo(() => { db.parents = db.parents.filter((x) => x !== row); });
        return { ...row };
      },
      update: async ({ where, data }: Row) => {
        await tick();
        const p = db.parents.find((x) => x.id === where.id)!;
        const before = { ...p };
        Object.assign(p, data);
        undo(() => Object.assign(p, before));
        return { ...p };
      },
    },
    parentStudent: {
      findUnique: async ({ where }: Row) => { await tick(); const k = where.parentId_studentId; return db.links.find((l) => l.parentId === k.parentId && l.studentId === k.studentId) ?? null; },
      count: async ({ where }: Row) => { await tick(); return db.links.filter((l) => l.studentId === where.studentId).length; },
      // the children of one parent (only the family names are read, to check that a second child fits the family)
      findMany: async ({ where }: Row) => { await tick(); return db.links.filter((l) => l.parentId === where.parentId).map((l) => ({ ...l, student: { lastName: db.students.find((x) => x.id === l.studentId)?.lastName ?? "" } })); },
      create: async ({ data }: Row) => {
        await tick();
        if (fault.linkCreate) throw new Error("simulated failure while linking the parent");
        if (db.links.some((l) => l.parentId === data.parentId && l.studentId === data.studentId)) throw unique(["parent_id", "student_id"]);
        const row = { ...data };
        db.links.push(row);
        undo(() => { db.links = db.links.filter((l) => l !== row); });
        return row;
      },
    },
    schoolClass: {
      findUnique: async ({ where }: Row) => { await tick(); return db.classes.find((c) => c.id === where.id) ?? null; },
      findMany: async () => db.classes,
    },
  };
}

const fakePrisma = {
  ...makeClient(),
  // Interactive transaction: if the function throws, everything it did is undone (like MySQL ROLLBACK).
  $transaction: async (arg: any) => {
    if (Array.isArray(arg)) return Promise.all(arg);
    const journal: Undo[] = [];
    try { return await arg(makeClient(journal)); } catch (e) { journal.reverse().forEach((u) => u()); throw e; }
  },
};

/** A VALID, unique Iranian national code for every test request (nine digits + check digit). */
function nationalCodeFor(i: number): string {
  const base = String(1234500 + i * 37).padStart(9, "0");
  const sum = base.split("").reduce((acc, d, k) => acc + Number(d) * (10 - k), 0);
  const r = sum % 11;
  return base + (r < 2 ? r : 11 - r);
}
const addEnrollment = (over: Row = {}) => {
  const i = nextId.enrollment++;
  const row = {
    id: i, firstName: "علی", lastName: `تست${i}`, nationalCode: nationalCodeFor(i), birthDate: new Date("2018-05-10"), gradeLevel: 1,
    fatherName: "رضا احمدی", parentPhone: `0912${String(1000000 + i).slice(-7)}`, address: "تهران، آدرس آزمایشی", previousEducation: null, notes: null, documents: null,
    status: "PENDING", adminNote: null, createdAt: new Date(), updatedAt: new Date(), ...over,
  };
  db.enrollments.push(row);
  return row;
};
const counts = () => ({ students: db.students.length, users: db.users.length, parents: db.parents.length, links: db.links.length });

async function main() {
  const prismaPath = require.resolve("../config/prisma");
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: { prisma: fakePrisma } } as unknown as NodeModule;

  const { default: app } = require("../app");
  const { env } = require("../config/env");
  const { approveEnrollment } = require("../modules/enrollments/enrollments.approval.service");
  const enrollments = require("../modules/enrollments/enrollments.service");
  const authService = require("../modules/auth/auth.service");
  const { jalaliYear } = require("../utils/jalaliYear");
  const { generateTempPassword } = require("../utils/tempPassword");
  const { parseLoginIdentifier } = require("../utils/identifiers");

  const year = jalaliYear();
  const statusOf = (e: Row) => db.enrollments.find((x) => x.id === e.id)!.status;
  const rejects = async (p: Promise<unknown>) => { try { await p; return null; } catch (e: any) { return e; } };

  section("1. Successful approval");
  const e1 = addEnrollment();
  const r1 = await approveEnrollment(e1.id, {});
  const s1 = db.students[0];
  const u1 = db.users.find((u) => u.id === s1?.userId);
  check("answer says: not approved before (alreadyApproved = false)", r1.approval.alreadyApproved === false);
  check("enrollment is now APPROVED", statusOf(e1) === "APPROVED");
  check("a Student row exists, copied from the request", Boolean(s1) && s1.nationalCode === e1.nationalCode && s1.firstName === e1.firstName && s1.lastName === e1.lastName && s1.fatherName === e1.fatherName && s1.gradeLevel === 1 && s1.birthDate === e1.birthDate);
  check("student is active", s1.isActive === true);
  check(`student code is generated (${year}-1-001)`, s1.studentCode === `${year}-1-001` && s1.entryYear === year && s1.entryGrade === 1 && s1.entrySequence === 1, s1.studentCode);
  check("a User exists: role STUDENT, no phone, same name", Boolean(u1) && u1!.role === "STUDENT" && !u1!.phone && u1!.firstName === e1.firstName);
  check("User and Student are linked (student.userId = user.id)", s1.userId === u1!.id);
  const temp = r1.approval.credentials?.temporaryPassword as string;
  check("the temporary password is shown once in the answer", typeof temp === "string" && temp.length === 10 && r1.approval.credentials.studentCode === s1.studentCode);
  check("the password is stored as a bcrypt hash, not as text", u1!.passwordHash.startsWith("$2") && !u1!.passwordHash.includes(temp) && bcrypt.compareSync(temp, u1!.passwordHash));
  check("the request itself is kept (nothing deleted)", db.enrollments.length === 1 && db.enrollments[0].nationalCode === e1.nationalCode);
  const login = await authService.login(parseLoginIdentifier(s1.studentCode), temp);
  check("the student can log in with his student code + temporary password", login.user.role === "STUDENT" && login.user.studentCode === s1.studentCode);
  check("the new student account is marked: must change the temporary password", u1!.mustChangePassword === true && login.user.mustChangePassword === true);
  check("a wrong password is refused", (await rejects(authService.login(parseLoginIdentifier(s1.studentCode), "wrong-password-1")))?.statusCode === 401);

  section("2. Approving the same request again");
  const before = counts();
  const hashBefore = u1!.passwordHash;
  const again = await approveEnrollment(e1.id, {});
  check("second approval answers alreadyApproved = true", again.approval.alreadyApproved === true && again.approval.student.studentCode === s1.studentCode);
  check("no new student, no new user, no new password", JSON.stringify(counts()) === JSON.stringify(before) && again.approval.credentials === null && u1!.passwordHash === hashBefore);

  section("3. Two admins approve the SAME request at the same moment");
  const e2 = addEnrollment();
  const b2 = counts();
  const [ra, rb] = await Promise.all([approveEnrollment(e2.id, {}), approveEnrollment(e2.id, {})]);
  check("exactly ONE student, ONE parent, ONE link and TWO users (student + parent) were created", db.students.length === b2.students + 1 && db.users.length === b2.users + 2 && db.parents.length === b2.parents + 1 && db.links.length === b2.links + 1, JSON.stringify(counts()));
  check("one answer created it, the other says alreadyApproved", [ra, rb].filter((r) => r.approval.alreadyApproved).length === 1);
  check("no student has a duplicate student code", new Set(db.students.map((s) => s.studentCode)).size === db.students.length);

  section("4. Student codes count up per entry year + grade");
  const e3 = addEnrollment();
  await approveEnrollment(e3.id, {});
  check(`next student in the same grade gets ${year}-1-003`, db.students.find((s) => s.nationalCode === e3.nationalCode)?.studentCode === `${year}-1-003`);
  const e4 = addEnrollment({ gradeLevel: 2 });
  await approveEnrollment(e4.id, {});
  check(`first student of grade 2 gets ${year}-2-001`, db.students.find((s) => s.nationalCode === e4.nationalCode)?.studentCode === `${year}-2-001`);
  const e5 = addEnrollment();
  await approveEnrollment(e5.id, { entryYear: 1400 });
  check("the admin can set the entry year (1400-1-001)", db.students.find((s) => s.nationalCode === e5.nationalCode)?.studentCode === "1400-1-001");
  db.classes.push({ id: 1, name: "اول الف", gradeLevel: 1, academicYear: "1403-1404" }, { id: 2, name: "ششم الف", gradeLevel: 6, academicYear: "1405-1406" });
  const e6 = addEnrollment();
  const r6 = await approveEnrollment(e6.id, { classId: 1 });
  const s6 = db.students.find((s) => s.nationalCode === e6.nationalCode)!;
  check("with a class: student is placed in it and the code uses the class' academic year (1403-1-001)", s6.classId === 1 && s6.studentCode === "1403-1-001" && r6.approval.student.className === "اول الف");

  section("5. Wrong input changes NOTHING");
  const e7 = addEnrollment();
  const b7 = counts();
  const wrongClass = await rejects(approveEnrollment(e7.id, { classId: 2 }));
  check("class of another grade -> 400", wrongClass?.statusCode === 400);
  const noClass = await rejects(approveEnrollment(e7.id, { classId: 999 }));
  check("unknown class -> 400", noClass?.statusCode === 400);
  check("unknown request id -> 404", (await rejects(approveEnrollment(999, {})))?.statusCode === 404);
  check("nothing was created and the request is still PENDING", JSON.stringify(counts()) === JSON.stringify(b7) && statusOf(e7) === "PENDING");

  section("6. A failure in the middle rolls EVERYTHING back");
  const e8 = addEnrollment();
  const b8 = counts();
  fault.userCreate = true;
  const f1 = await rejects(approveEnrollment(e8.id, {}));
  fault.userCreate = false;
  check("user creation fails -> error is reported", Boolean(f1));
  check("... and the request is NOT left APPROVED, nothing created", statusOf(e8) === "PENDING" && JSON.stringify(counts()) === JSON.stringify(b8));
  fault.studentCreate = true;
  const f2 = await rejects(approveEnrollment(e8.id, {}));
  fault.studentCreate = false;
  check("student creation fails AFTER the user was created -> error is reported", Boolean(f2));
  check("... the user is rolled back too (no orphan account), request still PENDING", statusOf(e8) === "PENDING" && JSON.stringify(counts()) === JSON.stringify(b8));
  fault.enrollmentUpdate = true;
  const f3 = await rejects(approveEnrollment(e8.id, {}));
  fault.enrollmentUpdate = false;
  check("saving the APPROVED status fails at the very end -> error is reported", Boolean(f3));
  check("... user AND student are rolled back (never a student without an APPROVED request, or the opposite)", statusOf(e8) === "PENDING" && JSON.stringify(counts()) === JSON.stringify(b8));
  await approveEnrollment(e8.id, {});
  check("after the problem is gone, approving works and reuses the freed student code", statusOf(e8) === "APPROVED" && counts().students === b8.students + 1);

  section("7. Old data and conflicts");
  const legacy = addEnrollment({ status: "APPROVED" }); // approved by the OLD flow: status changed, no student
  const bl = counts();
  const rl = await approveEnrollment(legacy.id, {});
  check("legacy request (APPROVED but no student) is repaired: student + user are created now", rl.approval.alreadyApproved === false && counts().students === bl.students + 1 && statusOf(legacy) === "APPROVED");
  const clash = addEnrollment();
  db.students.push({ id: nextId.student++, userId: null, nationalCode: clash.nationalCode, studentCode: "1399-3-001", entryYear: 1399, entryGrade: 3, entrySequence: 1, isActive: true });
  const bc = counts();
  const cErr = await rejects(approveEnrollment(clash.id, {}));
  check("a student with the same national code already exists (and the request is not approved) -> 409", cErr?.statusCode === 409 && statusOf(clash) === "PENDING" && JSON.stringify(counts()) === JSON.stringify(bc));
  const e9 = addEnrollment();
  check("PENDING -> REJECTED works", (await enrollments.updateStatus(e9.id, "REJECTED", "x")).status === "REJECTED");
  const ra9 = await enrollments.updateStatus(e9.id, "APPROVED", null, {});
  check("a rejected request can still be approved later", ra9.approval.alreadyApproved === false && statusOf(e9) === "APPROVED");
  const rev = await rejects(enrollments.updateStatus(e9.id, "REJECTED", null, {}));
  check("an approved request whose student exists cannot be turned back to REJECTED (409)", rev?.statusCode === 409 && statusOf(e9) === "APPROVED");

  section("8. The real HTTP route (PATCH /api/v1/enrollments/:id/status)");
  db.users.push({ id: 900, role: "ADMIN", isActive: true, phone: "09120000001", firstName: "مدیر", lastName: "سیستم", passwordHash: "x" });
  db.users.push({ id: 901, role: "TEACHER", isActive: true, phone: "09120000002", firstName: "معلم", lastName: "تست", passwordHash: "x" });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const cookieFor = (id: number) => `${CK}=${jwt.sign({}, env.jwtSecret, { subject: String(id) })}`;
  async function call(method: string, path: string, body?: unknown, cookie?: string) {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text };
  }
  const e10 = addEnrollment();
  check("no login -> 401", (await call("PATCH", `/enrollments/${e10.id}/status`, { status: "APPROVED" })).status === 401);
  check("teacher -> 403", (await call("PATCH", `/enrollments/${e10.id}/status`, { status: "APPROVED" }, cookieFor(901))).status === 403);
  check("nothing happened to the request so far", statusOf(e10) === "PENDING");
  check("class/entry year together with REJECTED -> 400", (await call("PATCH", `/enrollments/${e10.id}/status`, { status: "REJECTED", classId: 1 }, cookieFor(900))).status === 400);
  check("unknown status -> 400", (await call("PATCH", `/enrollments/${e10.id}/status`, { status: "DONE" }, cookieFor(900))).status === 400);
  const ok = await call("PATCH", `/enrollments/${e10.id}/status`, { status: "APPROVED", adminNote: "تأیید شد" }, cookieFor(900));
  check("admin approves -> 200 with the success message", ok.status === 200 && ok.json?.message === "درخواست ثبت‌نام تأیید شد و حساب دانش‌آموز ایجاد شد");
  check("answer: enrollment fields stay at the top level (status APPROVED)", ok.json?.data?.status === "APPROVED" && ok.json?.data?.id === e10.id);
  check("answer: approval.student.studentCode + one-time credentials", /^\d{4}-1-\d{3}$/.test(ok.json?.data?.approval?.student?.studentCode ?? "") && ok.json?.data?.approval?.credentials?.temporaryPassword?.length === 10 && ok.json?.data?.approval?.alreadyApproved === false);
  check("the admin note was saved", db.enrollments.find((e) => e.id === e10.id)!.adminNote === "تأیید شد");
  check("the answer never contains a password hash", !/passwordHash|\$2[aby]\$/.test(ok.text));
  const dup = await call("PATCH", `/enrollments/${e10.id}/status`, { status: "APPROVED" }, cookieFor(900));
  check("second click -> 200 with 'already approved' message, no credentials", dup.status === 200 && dup.json?.data?.approval?.alreadyApproved === true && dup.json?.data?.approval?.credentials === null && /قبلاً تأیید شده/.test(dup.json?.message));
  const waiting = addEnrollment();
  const list = await call("GET", "/enrollments?limit=50", undefined, cookieFor(900));
  const listed = list.json?.data?.find((r: Row) => r.id === e10.id);
  check("the admin list shows the created student for approved requests", list.status === 200 && /^\d{4}-1-\d{3}$/.test(listed?.student?.studentCode ?? ""));
  const pending = list.json?.data?.find((r: Row) => r.id === waiting.id);
  check("... and null for requests without a student", pending && pending.student === null);
  const noMore = await call("PATCH", `/enrollments/${e10.id}/status`, { status: "PENDING" }, cookieFor(900));
  check("turning an approved request back to PENDING -> 409", noMore.status === 409);
  server.close();

  // ---------------------------------------------------------------------------------------------------------
  // ---------------------------------------------------------------------------------------------------------
  section("11. Parent: found or created by mobile number, linked to the student");
  const PH = "09121234567";
  const p1 = addEnrollment({ parentPhone: "۰۹۱۲-۱۲۳ ۴۵۶۷", fatherName: "حسن رضایی", lastName: "رضایی" });
  const bp = counts();
  const rp1 = await approveEnrollment(p1.id, {});
  const parent1 = db.parents.find((x) => x.phone === PH);
  const pUser = db.users.find((u) => u.id === parent1?.userId);
  const pStudent = db.students.find((x) => x.nationalCode === p1.nationalCode)!;
  check("2. new parent: a Parent row (phone normalised, name split) and a User(PARENT) with the same phone", Boolean(parent1) && parent1!.firstName === "حسن" && parent1!.lastName === "رضایی" && pUser?.role === "PARENT" && pUser?.phone === PH);
  check("... linked to the new student (ParentStudent, FATHER)", db.links.some((l) => l.parentId === parent1!.id && l.studentId === pStudent.id && l.relationship === "FATHER"));
  check("... exactly: +1 student, +1 parent, +1 link, +2 users", counts().students === bp.students + 1 && counts().parents === bp.parents + 1 && counts().links === bp.links + 1 && counts().users === bp.users + 2);
  const pTemp = rp1.approval.parentCredentials?.temporaryPassword;
  check("the parent's one-time password is returned and is a DIFFERENT password from the student's", typeof pTemp === "string" && pTemp.length === 10 && pTemp !== rp1.approval.credentials.temporaryPassword && rp1.approval.parentCredentials.phone === PH);
  check("stored only as bcrypt hash; mustChangePassword = true", pUser!.passwordHash.startsWith("$2") && bcrypt.compareSync(pTemp, pUser!.passwordHash) && !pUser!.passwordHash.includes(pTemp) && pUser!.mustChangePassword === true);
  check("student and parent are two independent accounts (different users, student has no phone)", pUser!.id !== pStudent.userId && !db.users.find((u) => u.id === pStudent.userId)!.phone);
  const pl = await authService.login(parseLoginIdentifier("0912 123 4567"), pTemp);
  check("the parent logs in with phone + temporary password (role PARENT, must change)", pl.user.role === "PARENT" && pl.user.phone === PH && pl.user.mustChangePassword === true);
  check("a student code + the PARENT's password does not work", (await rejects(authService.login(parseLoginIdentifier(pStudent.studentCode), pTemp)))?.statusCode === 401);

  const hashBefore2 = pUser!.passwordHash;
  const p2 = addEnrollment({ parentPhone: PH, fatherName: "حسن رضایی", lastName: "رضایی" });
  const bp2 = counts();
  const rp2 = await approveEnrollment(p2.id, {});
  const st2 = db.students.find((x) => x.nationalCode === p2.nationalCode)!;
  check("3. second child, SAME phone: no new Parent, no new parent User", counts().parents === bp2.parents && counts().users === bp2.users + 1);
  check("... the existing parent is linked to the second student (+1 link)", counts().links === bp2.links + 1 && db.links.some((l) => l.parentId === parent1!.id && l.studentId === st2.id));
  check("... parent now has two children, and his password was NOT touched", db.links.filter((l) => l.parentId === parent1!.id).length === 2 && pUser!.passwordHash === hashBefore2);
  check("... no new parent password is shown; the answer tells it is an existing parent", rp2.approval.parentCredentials === null && rp2.approval.parent.isNew === false && rp2.approval.parent.id === parent1!.id);

  const bp3 = counts();
  await approveEnrollment(p2.id, {});
  check("approving the second request again adds no link, no parent, no user", JSON.stringify(counts()) === JSON.stringify(bp3));

  // two requests of the same NEW parent approved at the same moment
  const PH2 = "09127654321";
  const t1 = addEnrollment({ parentPhone: PH2, lastName: "احمدی" });
  const t2 = addEnrollment({ parentPhone: PH2, lastName: "احمدی" });
  const bt = counts();
  const [ta, tb] = await Promise.all([approveEnrollment(t1.id, {}), approveEnrollment(t2.id, {})]);
  check("two brothers approved at the same moment: ONE parent, ONE parent user, TWO links", counts().parents === bt.parents + 1 && counts().users === bt.users + 3 && counts().links === bt.links + 2 && db.users.filter((u) => u.phone === PH2).length === 1, JSON.stringify(counts()));
  check("... only ONE of the two answers carries a parent password", [ta, tb].filter((r) => r.approval.parentCredentials).length === 1);

  // an old student (approved before parents existed) gets his parent when the request is approved again
  const old = addEnrollment({ status: "APPROVED", parentPhone: "09125550001" });
  db.students.push({ id: nextId.student++, userId: null, nationalCode: old.nationalCode, studentCode: "1399-5-001", entryYear: 1399, entryGrade: 5, entrySequence: 1, isActive: true, firstName: "ق", lastName: "ق", gradeLevel: 1 });
  const bo = counts();
  const ro = await approveEnrollment(old.id, {});
  check("old approved student without a parent: parent is created + linked now, student untouched", ro.approval.alreadyApproved === true && counts().students === bo.students && counts().parents === bo.parents + 1 && counts().links === bo.links + 1 && Boolean(ro.approval.parentCredentials));

  // number of an admin / teacher
  const clashP = addEnrollment({ parentPhone: "09120000001" });
  const bcl = counts();
  const cp = await rejects(approveEnrollment(clashP.id, {}));
  check("a parent number that belongs to the ADMIN account -> 409, everything rolled back, admin untouched", cp?.statusCode === 409 && JSON.stringify(counts()) === JSON.stringify(bcl) && statusOf(clashP) === "PENDING" && db.users.find((u) => u.id === 900)!.passwordHash === "x");
  const landline = addEnrollment({ parentPhone: "02133445566" });
  const bl2 = counts();
  const rl2 = await approveEnrollment(landline.id, {});
  check("a landline number: student approved, NO parent account, a warning for the admin", counts().students === bl2.students + 1 && counts().parents === bl2.parents && Boolean(rl2.approval.parentWarning) && rl2.approval.parent === null);

  // failures inside the parent steps
  const pf = addEnrollment({ parentPhone: "09125550002" });
  const bpf = counts();
  fault.parentCreate = true; const pf1 = await rejects(approveEnrollment(pf.id, {})); fault.parentCreate = false;
  check("parent creation fails -> student, student user AND parent user are rolled back; request stays PENDING", Boolean(pf1) && JSON.stringify(counts()) === JSON.stringify(bpf) && statusOf(pf) === "PENDING");
  fault.linkCreate = true; const pf2 = await rejects(approveEnrollment(pf.id, {})); fault.linkCreate = false;
  check("linking fails at the very end -> everything rolled back (no parent without a child, no orphan user)", Boolean(pf2) && JSON.stringify(counts()) === JSON.stringify(bpf) && statusOf(pf) === "PENDING");
  await approveEnrollment(pf.id, {});
  check("after the problem is gone the approval works", statusOf(pf) === "APPROVED" && counts().parents === bpf.parents + 1);

  section("10. First login: temporary password -> forced change -> own password");
  const server2 = app.listen(0);
  const base2 = `http://127.0.0.1:${(server2.address() as AddressInfo).port}/api/v1`;
  async function call2(method: string, path: string, body?: unknown, cookie?: string) {
    const res = await fetch(base2 + path, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, cookie: res.headers.getSetCookie?.()[0]?.split(";")[0] as string | undefined };
  }
  const e11 = addEnrollment();
  const ap = (await call2("PATCH", `/enrollments/${e11.id}/status`, { status: "APPROVED" }, cookieFor(900))).json.data.approval;
  const code = ap.credentials.studentCode as string;
  const tempPw = ap.credentials.temporaryPassword as string;

  let r = await call2("POST", "/auth/login", { identifier: code, password: tempPw });
  check("1. student logs in with student code + temporary password (200 + cookie)", r.status === 200 && Boolean(r.cookie) && r.json?.data?.user?.role === "STUDENT");
  check("... and the answer says mustChangePassword = true (no hash, no password in it)", r.json?.data?.user?.mustChangePassword === true && !/passwordHash|\$2[aby]\$/.test(r.text) && !r.text.includes(tempPw));
  const tempCookie = r.cookie!;
  r = await call2("GET", "/auth/me", undefined, tempCookie);
  check("/auth/me works with the temporary password (the page needs it after F5)", r.status === 200 && r.json?.data?.user?.mustChangePassword === true);
  r = await call2("GET", "/panel/student/overview", undefined, tempCookie);
  check("the student panel API is BLOCKED while the password is temporary (403 + code)", r.status === 403 && r.json?.code === "PASSWORD_CHANGE_REQUIRED", `status ${r.status}`);
  r = await call2("GET", "/enrollments", undefined, tempCookie);
  check("any other API is blocked too (403)", r.status === 403);

  r = await call2("POST", "/auth/change-password", { currentPassword: tempPw, newPassword: "Abcdef12", confirmPassword: "Abcdef12" });
  check("change-password without login -> 401", r.status === 401);
  r = await call2("POST", "/auth/change-password", { currentPassword: "Wrong-pass1", newPassword: "Abcdef12", confirmPassword: "Abcdef12" }, tempCookie);
  check("wrong current password -> 400, nothing changed", r.status === 400 && db.users.find((u) => u.id === u1!.id) !== undefined && bcrypt.compareSync(tempPw, db.users.find((u) => u.id === db.students.find((s) => s.studentCode === code)!.userId)!.passwordHash));
  r = await call2("POST", "/auth/change-password", { currentPassword: tempPw, newPassword: "Abcdef12", confirmPassword: "Different12" }, tempCookie);
  check("repeat does not match -> 400", r.status === 400 && r.json?.errors?.some((e: Row) => e.field === "confirmPassword"));
  r = await call2("POST", "/auth/change-password", { currentPassword: tempPw, newPassword: "short1", confirmPassword: "short1" }, tempCookie);
  check("too short -> 400", r.status === 400 && r.json?.errors?.some((e: Row) => e.field === "newPassword"));
  r = await call2("POST", "/auth/change-password", { currentPassword: tempPw, newPassword: "onlyletters", confirmPassword: "onlyletters" }, tempCookie);
  check("no digit -> 400", r.status === 400);
  r = await call2("POST", "/auth/change-password", { currentPassword: tempPw, newPassword: tempPw, confirmPassword: tempPw }, tempCookie);
  check("new password equal to the old one -> 400", r.status === 400);

  r = await call2("POST", "/auth/change-password", { currentPassword: tempPw, newPassword: "MyOwn-Pass9", confirmPassword: "MyOwn-Pass9" }, tempCookie);
  check("2./3. correct change -> 200 + a NEW cookie", r.status === 200 && Boolean(r.cookie) && r.cookie !== tempCookie, `status ${r.status}`);
  check("... mustChangePassword is false now", r.json?.data?.user?.mustChangePassword === false);
  const ownCookie = r.cookie!;
  const stuUser = db.users.find((u) => u.id === db.students.find((s) => s.studentCode === code)!.userId)!;
  check("the database stores only the hash of the new password; flag cleared; time saved", stuUser.mustChangePassword === false && stuUser.passwordChangedAt instanceof Date && bcrypt.compareSync("MyOwn-Pass9", stuUser.passwordHash) && !stuUser.passwordHash.includes("MyOwn-Pass9"));
  r = await call2("GET", "/auth/me", undefined, tempCookie);
  check("the OLD token (before the change) is dead (401)", r.status === 401);
  r = await call2("POST", "/auth/login", { identifier: code, password: tempPw });
  check("4. the old (temporary) password is rejected (401)", r.status === 401);
  r = await call2("POST", "/auth/login", { identifier: code, password: "MyOwn-Pass9" });
  check("5. the new password works", r.status === 200 && r.json?.data?.user?.mustChangePassword === false);
  const loginCookie = r.cookie!;
  r = await call2("GET", "/auth/me", undefined, ownCookie);
  check("the cookie from the change also works (refresh keeps the session)", r.status === 200 && r.json?.data?.user?.studentCode === code && r.json?.data?.user?.mustChangePassword === false);
  r = await call2("GET", "/panel/student/overview", undefined, loginCookie);
  check("the student panel API is no longer blocked by the password rule (not 401/403)", r.status !== 401 && r.status !== 403, `status ${r.status}`);
  r = await call2("GET", "/enrollments", undefined, loginCookie);
  check("6. student is still denied the admin API (403, not the password code)", r.status === 403 && r.json?.code === undefined);
  r = await call2("GET", "/enrollments");
  check("7. nobody logged in -> 401", r.status === 401);
  // --- the parent of that approval: phone + temporary password -> forced change -> parent role only
  const pc = ap.parentCredentials as { phone: string; temporaryPassword: string };
  r = await call2("POST", "/auth/login", { identifier: pc.phone, password: pc.temporaryPassword });
  check("parent logs in over HTTP with phone + temporary password; must change it", r.status === 200 && r.json?.data?.user?.role === "PARENT" && r.json?.data?.user?.mustChangePassword === true);
  const pCookie = r.cookie!;
  r = await call2("GET", "/panel/parent/children", undefined, pCookie);
  check("parent panel API is blocked until the change (403 PASSWORD_CHANGE_REQUIRED)", r.status === 403 && r.json?.code === "PASSWORD_CHANGE_REQUIRED", `status ${r.status}`);
  r = await call2("POST", "/auth/change-password", { currentPassword: pc.temporaryPassword, newPassword: "Parent-New7", confirmPassword: "Parent-New7" }, pCookie);
  check("parent changes the password (200, new cookie)", r.status === 200 && Boolean(r.cookie) && r.json?.data?.user?.mustChangePassword === false);
  const pOwn = r.cookie!;
  r = await call2("GET", "/panel/parent/children", undefined, pOwn);
  check("parent panel API is now allowed (not 401/403)", r.status !== 401 && r.status !== 403, `status ${r.status}`);
  r = await call2("GET", "/enrollments", undefined, pOwn);
  check("parent is denied the admin API (403)", r.status === 403);
  r = await call2("GET", "/panel/student/overview", undefined, pOwn);
  check("parent is denied the student API (403)", r.status === 403);
  r = await call2("GET", "/panel/parent/children", undefined, loginCookie);
  check("student is denied the parent API (403)", r.status === 403);

  r = await call2("POST", "/auth/logout", undefined, loginCookie);
  check("9. logout clears the cookie", r.status === 200 && new RegExp(CK + "=;").test(r.cookie ? r.cookie + ";" : ""));
  r = await call2("POST", "/auth/login", { identifier: code, password: tempPw });
  check("... and still no way in with the temporary password", r.status === 401);
  server2.close();

  section("9. Helpers");
  const pw = Array.from({ length: 300 }, () => generateTempPassword());
  check("temporary passwords: 10 chars, upper + lower + digit, all different", pw.every((p) => p.length === 10 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p)) && new Set(pw).size === pw.length);

  console.log(`\n${failed === 0 ? "ALL GOOD" : "SOME CHECKS FAILED"}:  ${passed} passed, ${failed} failed.`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error("Test crashed:", e); process.exit(1); });
