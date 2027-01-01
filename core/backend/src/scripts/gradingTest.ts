/**
 * Grading-mode rules without a database: npm run grading:test
 *  - effective mode per grade (AUTO boundary, OFF / DESCRIPTIVE / NUMERIC)
 *  - grade value validation (score XOR level, Persian messages, 403 when OFF)
 *  - teacher grade schemas (old numeric payloads still parse; level payloads parse; delete = both null)
 *  - owner brand schema + settings ownership classification of the new school_info columns
 *  - class-teachers payload schema
 */
process.env.DATABASE_URL ??= "mysql://grading-test:grading-test@localhost:3306/grading_test";

let failed = 0;
const ok = (name: string, cond: boolean, detail = "") => {
  console.log(`${cond ? "✔" : "✘"} ${name}`);
  if (!cond) { failed++; if (detail) console.log("   ", detail); }
};

async function main() {
  const { resolveEffectiveMode, validateGradeValue, assertGradingEnabled, DESCRIPTIVE_LEVEL_LABELS, DESCRIPTIVE_LEVELS } =
    await import("../modules/panel/grading");
  const { saveGradeSchema, saveGradesBatchSchema } = await import("../modules/panel/teacher.schema");
  const { classTeachersSchema } = await import("../modules/panel/classes.schema");
  const { ownerBrandSchema } = await import("../modules/owner/ownerBrand");
  const { SCHOOL_INFO_OWNER_FIELDS } = await import("../config/settingsOwnership");

  // ---- effective mode
  const auto = { gradingMode: "AUTO" as const, descriptiveMaxGrade: 6 };
  ok("AUTO: grade 1 and 6 are descriptive, 7+ numeric", resolveEffectiveMode(auto, 1) === "DESCRIPTIVE" && resolveEffectiveMode(auto, 6) === "DESCRIPTIVE" && resolveEffectiveMode(auto, 7) === "NUMERIC");
  ok("AUTO with descriptiveMaxGrade 3: grade 3 descriptive, 4 numeric", resolveEffectiveMode({ gradingMode: "AUTO", descriptiveMaxGrade: 3 }, 3) === "DESCRIPTIVE" && resolveEffectiveMode({ gradingMode: "AUTO", descriptiveMaxGrade: 3 }, 4) === "NUMERIC");
  ok("OFF / DESCRIPTIVE / NUMERIC ignore the grade", resolveEffectiveMode({ gradingMode: "OFF", descriptiveMaxGrade: 6 }, 1) === "OFF" && resolveEffectiveMode({ gradingMode: "DESCRIPTIVE", descriptiveMaxGrade: 6 }, 12) === "DESCRIPTIVE" && resolveEffectiveMode({ gradingMode: "NUMERIC", descriptiveMaxGrade: 6 }, 1) === "NUMERIC");

  // ---- OFF -> 403 with the exact Persian message
  let offError: any = null;
  try { await assertGradingEnabled(3, { gradingMode: "OFF", descriptiveMaxGrade: 6 }); } catch (e) { offError = e; }
  ok("OFF: assertGradingEnabled throws 403 «ارزشیابی برای این مدرسه غیرفعال است»", offError?.statusCode === 403 && offError?.message === "ارزشیابی برای این مدرسه غیرفعال است");
  ok("enabled: assertGradingEnabled returns the mode", (await assertGradingEnabled(3, auto)) === "DESCRIPTIVE" && (await assertGradingEnabled(9, auto)) === "NUMERIC");

  // ---- value validation
  const throws = (fn: () => unknown) => { try { fn(); return null; } catch (e: any) { return e; } };
  ok("DESCRIPTIVE: a level alone is stored (score null)", JSON.stringify(validateGradeValue("DESCRIPTIVE", { level: "VERY_GOOD" })) === JSON.stringify({ score: null, level: "VERY_GOOD" }));
  ok("DESCRIPTIVE: a numeric score is refused", throws(() => validateGradeValue("DESCRIPTIVE", { score: 18 }))?.statusCode === 400);
  ok("DESCRIPTIVE: score + level together is refused", throws(() => validateGradeValue("DESCRIPTIVE", { score: 18, level: "GOOD" }))?.statusCode === 400);
  ok("DESCRIPTIVE: no value is refused", throws(() => validateGradeValue("DESCRIPTIVE", {}))?.statusCode === 400);
  ok("NUMERIC: a score alone is stored (level null), 0 and 20 included", validateGradeValue("NUMERIC", { score: 0 }).score === 0 && validateGradeValue("NUMERIC", { score: 20 }).level === null);
  ok("NUMERIC: a level is refused, score above 20 / below 0 refused", !!throws(() => validateGradeValue("NUMERIC", { level: "GOOD" })) && !!throws(() => validateGradeValue("NUMERIC", { score: 20.5 })) && !!throws(() => validateGradeValue("NUMERIC", { score: -1 })));
  ok("level labels are the four Persian levels", DESCRIPTIVE_LEVELS.length === 4 && DESCRIPTIVE_LEVEL_LABELS.VERY_GOOD === "خیلی خوب" && DESCRIPTIVE_LEVEL_LABELS.NEEDS_EFFORT === "نیازمند تلاش");

  // ---- teacher schemas (backward compatible)
  ok("saveGrade: old numeric payload still parses", saveGradeSchema.safeParse({ studentId: 1, subjectId: 2, term: 1, examType: "QUIZ", score: 17.5 }).success);
  ok("saveGrade: descriptive payload parses", saveGradeSchema.safeParse({ studentId: 1, subjectId: 2, term: 1, examType: "QUIZ", level: "GOOD" }).success);
  ok("saveGrade: bad level / score above 20 refused", !saveGradeSchema.safeParse({ studentId: 1, subjectId: 2, term: 1, examType: "QUIZ", level: "GREAT" }).success && !saveGradeSchema.safeParse({ studentId: 1, subjectId: 2, term: 1, examType: "QUIZ", score: 21 }).success);
  const batch = saveGradesBatchSchema.safeParse({
    classId: 1, subjectId: 2, term: 1,
    changes: [
      { studentId: 1, examType: "QUIZ", score: 15 },
      { studentId: 2, examType: "QUIZ", level: "ACCEPTABLE" },
      { studentId: 3, examType: "QUIZ", score: null, level: null },
      { studentId: 4, examType: "QUIZ", score: null },
    ],
  });
  ok("batch: numeric, level and both-null (delete) changes parse", batch.success);
  ok("batch: bad level refused", !saveGradesBatchSchema.safeParse({ classId: 1, subjectId: 2, term: 1, changes: [{ studentId: 1, examType: "QUIZ", level: "X" }] }).success);

  // ---- class teachers payload
  ok("classTeachers: assignments with teacher / null parse, junk refused",
    classTeachersSchema.safeParse({ assignments: [{ subjectId: 1, teacherId: 5 }, { subjectId: 2, teacherId: null }] }).success &&
    !classTeachersSchema.safeParse({ assignments: [{ subjectId: 1 }] }).success &&
    !classTeachersSchema.safeParse({ assignments: [{ subjectId: 1, teacherId: 5, extra: 1 }] }).success);

  // ---- owner-managed classification + owner schema
  ok("gradingMode/descriptiveMaxGrade are owner-managed school_info fields",
    (SCHOOL_INFO_OWNER_FIELDS as readonly string[]).includes("gradingMode") && (SCHOOL_INFO_OWNER_FIELDS as readonly string[]).includes("descriptiveMaxGrade"));
  ok("owner brand accepts grading fields, refuses bad ones",
    ownerBrandSchema.safeParse({ gradingMode: "AUTO", descriptiveMaxGrade: 6 }).success &&
    !ownerBrandSchema.safeParse({ gradingMode: "HALF" }).success &&
    !ownerBrandSchema.safeParse({ descriptiveMaxGrade: 99 }).success);

  // ---- online exam grade: skipped unless NUMERIC, academic year from the exam class
  const { recordExamGrade } = await import("../modules/panel/examGrade");
  const fakeTx = (gradingMode: string, created: any[]) => ({
    schoolClass: { findUnique: async () => ({ gradeLevel: 3, academicYear: "1405-1406" }) },
    schoolInfo: { findFirst: async () => ({ gradingMode, descriptiveMaxGrade: 6 }) },
    grade: {
      findFirst: async () => null,
      create: async ({ data }: any) => { created.push(data); return data; },
      update: async () => { throw new Error("must not update"); },
    },
  }) as never;
  const exam = { id: 9, classId: 1, subjectId: 2, examDate: new Date("2026-10-27T00:00:00.000Z") };
  for (const mode of ["DESCRIPTIVE", "OFF", "AUTO"]) {
    const created: any[] = [];
    const wrote = await recordExamGrade(fakeTx(mode, created), exam, 5, 15, 7);
    ok(`online exam grade: ${mode} for grade 3 writes NO Grade row`, wrote === false && created.length === 0);
  }
  const createdNumeric: any[] = [];
  const wroteNumeric = await recordExamGrade(fakeTx("NUMERIC", createdNumeric), exam, 5, 15, 7);
  ok("online exam grade: NUMERIC writes score + class academicYear + level null",
    wroteNumeric === true && createdNumeric.length === 1 && createdNumeric[0].score === 15 && createdNumeric[0].level === null && createdNumeric[0].academicYear === "1405-1406");

  console.log(failed === 0 ? "\nAll grading checks passed." : `\n${failed} check(s) FAILED.`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
