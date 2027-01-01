// Shapes of the data returned by /api/v1/panel/... and /api/v1/auth/...
export type Role = "ADMIN" | "TEACHER" | "STUDENT" | "PARENT" | "STAFF";

/** Same names as the backend (utils/permissions.ts). The server checks them on every request; the website only hides what you may not use. */
/** A permission name such as "NEWS_EDIT". The list of all names (with Persian labels) comes from the server (GET /panel/admin/permissions), it is not copied here. */
export type Permission = string;
export interface PermissionDef { key: Permission; label: string }
export interface PermissionGroup { key: string; label: string; items: PermissionDef[] }

export interface AuthUser { id: number; phone: string | null; username?: string | null; studentCode: string | null; role: Role; firstName: string; lastName: string; mustChangePassword: boolean; /** false = the school switched password change off for this role */ canChangePassword?: boolean; position: string | null; permissions: Permission[] }

export type Weekday = "SATURDAY" | "SUNDAY" | "MONDAY" | "TUESDAY" | "WEDNESDAY" | "THURSDAY";
export type AttendanceStatus = "PRESENT" | "ABSENT" | "LATE" | "EXCUSED";
export type ExamType = "QUIZ" | "MIDTERM" | "FINAL" | "CLASSWORK";

export interface ScheduleItem { id: number; weekday: Weekday | null; startTime: string | null; endTime: string | null; subject: string; teacher: string | null }
export type DescriptiveLevel = "VERY_GOOD" | "GOOD" | "ACCEPTABLE" | "NEEDS_EFFORT";
export type GradingMode = "AUTO" | "OFF" | "DESCRIPTIVE" | "NUMERIC";
export interface GradeItem { id: number; subjectId: number; subject: string; term: number; examType: ExamType; score: number | null; level: DescriptiveLevel | null; academicYear: string; examId: number | null; title: string | null; createdAt: string }
export type SubmissionStatus = "NOT_SUBMITTED" | "SUBMITTED" | "LATE" | "NOT_REQUIRED"; // NOT_REQUIRED: the teacher did not ask for an answer
/** One homework as a student (or his parent) sees it, with THIS student's state. */
export interface HomeworkItem {
  id: number; title: string; description: string | null; dueDate: string; deadline: string; isActive: boolean; requiresSubmission: boolean; subjectId: number; subject: string; className: string; teacher: string | null;
  hasAttachment: boolean; attachmentName: string | null; status: SubmissionStatus; pastDeadline: boolean;
  submission: { note: string | null; fileName: string | null; submittedAt: string } | null;
}
export interface AttendanceRecord { id: number; date: string; status: AttendanceStatus; note: string | null }

export interface StudentOverview {
  student: {
    id: number; firstName: string; lastName: string; nationalCode: string; birthDate: string; gradeLevel: number; fatherName: string;
    class: { id: number; name: string; academicYear: string; homeroomTeacher: string | null } | null;
  };
  schedule: ScheduleItem[];
  grades: GradeItem[];
  gradingMode: "OFF" | "DESCRIPTIVE" | "NUMERIC";
  reportCard: { subjects: { subject: string; term1: number | null; term2: number | null }[]; term1Average: number | null; term2Average: number | null };
  attendance: { records: AttendanceRecord[]; summary: { present: number; absent: number; late: number; excused: number } };
  homeworks: HomeworkItem[];
  /** unanswered homework per subject (only active homework that needs an answer) */
  homeworkPending: { subjectId: number; subject: string; pending: number }[];
  /** the subject cards of the homework page: how many active homework, how many still unanswered */
  homeworkSubjects: SubjectCount[];
  /** the subject categories of the grades page (class lessons + lessons with grades) */
  gradeSubjects: SubjectCount[];
  exams: ExamItem[];
  /** the subject cards of the exams page */
  examSubjects: (SubjectCount & { notTaken: number; pendingGrading: number; graded: number })[];
}
export interface SubjectCount { subjectId: number; subject: string; total: number; pending?: number }

export interface ChildSummary { id: number; firstName: string; lastName: string; gradeLevel: number; className: string | null; relationship: string }

/** A number is null when the logged-in user may not see that area (the card is then hidden). */
export interface AdminStats {
  pendingEnrollments: number | null; totalEnrollments: number | null; unreadMessages: number | null; students: number | null; parents: number | null;
  teachers: number | null; staffAccounts: number | null; publishedNews: number | null; draftNews: number | null; upcomingEvents: number | null; staffMembers: number | null;
}

export interface StaffRow {
  key: string; userId: number | null; teacherId: number | null; firstName: string; lastName: string; phone: string | null; nationalCode?: string | null; position: string | null;
  role: "STAFF" | "TEACHER"; isActive: boolean; mustChangePassword: boolean; permissions: Permission[]; createdAt: string; hasAccount: boolean;
}
/** Shown ONCE after an account is created. The server cannot show it again. */
export interface NewAccount { user: StaffRow; credentials: { username?: string; phone: string; temporaryPassword: string } }
export interface StudentListRow { id: number; studentCode: string; firstName: string; lastName: string; gradeLevel: number; classId: number | null; className: string | null; isActive: boolean; createdAt: string }
export interface ParentListRow { id: number; firstName: string; lastName: string; phone: string; nationalCode: string | null; createdAt: string; hasAccount: boolean; isActive: boolean; children: { name: string; studentCode: string }[] }
export type EnrollmentStatus = "PENDING" | "APPROVED" | "REJECTED";
export interface EnrollmentRow {
  id: number; firstName: string; lastName: string; nationalCode: string; birthDate: string; gradeLevel: number; fatherName: string;
  parentPhone: string; parentNationalCode: string | null; address: string; previousEducation: string | null; notes: string | null; status: EnrollmentStatus;
  adminNote: string | null; createdAt: string;
  /** The student created from this request (null while there is none). Sent by the server in the admin list. */
  student?: { id: number; studentCode: string } | null;
}

/** Part of the answer when the admin approves a request (PATCH /enrollments/:id/status with status APPROVED). */
export interface EnrollmentApproval {
  /** true = the student already existed; nothing new was created */
  alreadyApproved: boolean;
  student: { id: number; studentCode: string; firstName: string; lastName: string; gradeLevel: number; classId: number | null; className: string | null };
  /** The temporary password is shown ONLY here, once, when a new account was created. */
  credentials: { username: string; studentCode: string; temporaryPassword: string } | null;
  /** The parent found or created by mobile number (null when the number was not a valid mobile). */
  parent: { id: number; firstName: string; lastName: string; phone: string; isNew: boolean; accountCreated: boolean } | null;
  /** One-time password of a NEW parent account. null = the parent already had an account (his password is untouched). */
  parentCredentials: { username?: string; phone: string; temporaryPassword: string } | null;
  parentWarning: string | null;
}
export interface ClassOption { id: number; name: string; gradeLevel: number; academicYear: string }
export interface ContactMessageRow { id: number; name: string; email: string; phone: string | null; subject: string; message: string; isRead: boolean; createdAt: string }

export interface TeacherClass {
  id: number; name: string; gradeLevel: number; academicYear: string; studentCount: number; isHomeroom: boolean;
  subjects: { id: number; title: string }[];
}
export interface ClassStudent { id: number; firstName: string; lastName: string }
export interface TeacherScheduleItem { id: number; weekday: Weekday | null; startTime: string | null; endTime: string | null; subject: string; className: string }
export interface GradeSheetRow { studentId: number; firstName: string; lastName: string; scores: Partial<Record<ExamType, number>>; levels: Partial<Record<ExamType, DescriptiveLevel>> }
export interface GradeSheet { mode: "DESCRIPTIVE" | "NUMERIC"; academicYear: string; students: GradeSheetRow[] }
export interface ClassTeachers { homeroomTeacherId: number | null; subjects: { subjectId: number; title: string; teacherId: number | null }[] }
export interface TeacherHomework {
  id: number; title: string; description: string | null; dueDate: string; isActive: boolean; requiresSubmission: boolean; subject: string; className: string; classId: number; subjectId: number;
  hasAttachment: boolean; attachmentName: string | null; studentCount: number; submittedCount: number; lateCount: number;
}
export interface HomeworkSubmissionRow { studentId: number; studentCode: string; firstName: string; lastName: string; status: SubmissionStatus; submittedAt: string | null; note: string | null; hasFile: boolean; fileName: string | null }
export interface HomeworkSubmissions { homework: { id: number; title: string; className: string; subject: string; dueDate: string }; students: HomeworkSubmissionRow[] }

/** News as the admin sees it (drafts included). `content` only when one item is loaded for editing. */
export interface AdminNewsRow {
  id: number; title: string; slug: string; summary: string; imageUrl: string | null; author: string; categoryId: number;
  status: "PUBLISHED" | "DRAFT"; publishedAt: string | null; category: { id: number; name: string; slug: string };
}
export interface AdminNewsFull extends AdminNewsRow { content: string }
/** A teacher's public profile as the admin sees it (no account data except "has a login"). */
export interface AdminTeacherRow {
  id: number; firstName: string; lastName: string; position: string; subject: string; degree: string; experienceYears: number;
  bio: string | null; imageUrl: string | null; sortOrder: number; isActive: boolean; hasAccount: boolean;
}

// ---- Class management (admin) ----
export interface AdminClassRow { id: number; name: string; gradeLevel: number; academicYear: string; homeroomTeacherId: number | null; homeroomTeacher: string | null; studentCount: number }
export interface AdminClassStudent { id: number; studentCode: string; firstName: string; lastName: string; gradeLevel: number; isActive: boolean }
export interface AdminClassDetail extends AdminClassRow { students: AdminClassStudent[] }
export interface ClassTeacherOption { id: number; name: string }
export interface ClassInput { name: string; gradeLevel: number; academicYear: string; homeroomTeacherId: number | null }

// ---- Weekly timetable (admin) ----
export interface ScheduleSession { id: number; classId: number; weekday: Weekday; startTime: string; endTime: string; subjectId: number; subject: string; teacherId: number | null; teacher: string | null }
export interface ClassScheduleData { class: { id: number; name: string; gradeLevel: number; academicYear: string; homeroomTeacher: string | null }; sessions: ScheduleSession[] }
export interface SubjectOption { id: number; title: string; gradeLevel: number | null; isActive: boolean }
export interface SessionInput { weekday: Weekday; startTime: string; endTime: string; subjectId: number; teacherId: number | null }

// ---- Subjects and exams ----
export interface AdminSubject { id: number; title: string; gradeLevel: number | null; isActive: boolean }
export type ExamKind = "MULTIPLE_CHOICE" | "DESCRIPTIVE";
export type ExamPhase = "UPCOMING" | "OPEN" | "CLOSED";
export interface ExamRow { id: number; title: string | null; kind: ExamKind | null; phase: ExamPhase; classId: number; className: string; subjectId: number; subject: string; examDate: string; startTime: string; endTime: string; description: string | null }
export interface ExamSubmissionInfo { submittedAt: string; totalCount: number | null; correctCount: number | null; wrongCount: number | null; blankCount: number | null; percent: number | null; score: number | null; maxScore: number; hasFile: boolean; fileName: string | null }
/** An exam in the student / parent list, with THIS student's state. */
export type ExamStatus = "NOT_TAKEN" | "PENDING_GRADING" | "GRADED" | "NOT_ONLINE";
export interface ExamItem extends ExamRow { status: ExamStatus; submission: ExamSubmissionInfo | null }
export interface ExamQuestionPublic { id: number; position: number; text: string; options: { id: number; text: string }[] }
export interface ExamQuestionResult extends ExamQuestionPublic { selectedOptionId: number | null; correctOptionId: number | null; isCorrect: boolean | null }
export interface ExamDetail { exam: ExamRow; submission: ExamSubmissionInfo | null; questions: ExamQuestionPublic[] | null; result: ExamQuestionResult[] | null }
export interface TeacherExamRow extends ExamRow { canManage: boolean; questionCount: number; submittedCount: number; studentCount: number }
export interface TeacherQuestion { id: number; position: number; text: string; options: { id: number; text: string; isCorrect: boolean }[] }
export interface TeacherExamDetail { exam: ExamRow; questions: TeacherQuestion[] }
export interface ExamSheetRow { studentId: number; studentCode: string; firstName: string; lastName: string; submitted: boolean; submittedAt: string | null; correctCount: number | null; wrongCount: number | null; blankCount: number | null; percent: number | null; hasFile: boolean; fileName: string | null }
export interface ExamSheets { exam: ExamRow; students: ExamSheetRow[] }
export interface TeacherExamInput { classId: number; subjectId: number; title: string; kind: ExamKind; examDate: string; startTime: string; endTime: string; description: string | null }
/** multiple choice: all three; descriptive: only `text` */
export interface QuestionInput { text: string; options?: string[]; correctIndex?: number }
export interface ExamInput { classId: number; subjectId: number; examDate: string; startTime: string; endTime: string; description: string | null }

// ---- Homepage management (GET /panel/admin/homepage) ----
export interface AdminHomeStat { id: number; label: string; value: number; prefix: string | null; suffix: string | null; icon: string | null; sortOrder: number; isActive: boolean }
export interface AdminHomepage {
  heroImageUrl: string | null; usesDefaultImage: boolean; maxStats: number; stats: AdminHomeStat[];
  /** what THIS user may change (the server computes it from the HOMEPAGE_* permissions) */
  can: { editImage: boolean; editStats: boolean };
}
export interface HomeStatInput { label: string; value: number; prefix: string | null; suffix: string | null; sortOrder: number; isActive: boolean }

// ---- Online classes (fixed rooms + sessions), admin area. Mirrors the backend answers of /panel/admin/online-rooms and /online-sessions ----
export type OnlinePlatform = "SKYROOM" | "FANOTECH" | "OTHER";
export type OnlineSessionStatus = "SCHEDULED" | "CANCELLED" | "COMPLETED";
export type OnlineSessionPhase = "UPCOMING" | "ACTIVE" | "ENDED" | "CANCELLED" | "COMPLETED";

/** A room as lists and details give it to everybody with VIEW: never the link or the password. */
export interface OnlineRoomRow {
  id: number; classId: number; className: string; platform: OnlinePlatform; platformLabel: string | null; title: string; isActive: boolean;
  /** yes/no: personal login links are used for this room */
  skyroomConnected?: boolean;
  createdAt: string; updatedAt: string;
  /** false = the server left the private fields out (the user has no ONLINE_SESSIONS_EDIT) */
  privateIncluded?: boolean;
}
/** Only ADMIN / STAFF with ONLINE_SESSIONS_EDIT receive these private fields. */
export interface OnlineRoomDetail extends OnlineRoomRow { joinUrl?: string; accessNote?: string | null; skyroomRoomId?: number | null; createdBy?: string | null; updatedBy?: string | null }

export interface OnlineRoomInput { classId: number; platform: OnlinePlatform; platformLabel?: string | null; title: string; joinUrl: string; accessNote?: string | null; skyroomRoomId?: number | null }
export interface OnlineRoomUpdate { title?: string; joinUrl?: string; accessNote?: string | null; platformLabel?: string | null; skyroomRoomId?: number | null }
/** A room of the Skyroom account (getRooms); linkedRoomId = the school room that already uses it. */
export interface SkyroomRoomOption { id: number; name: string; title: string | null; linkedRoomId: number | null }
/** Also true: the personal login link was made for this user (no password needed). */

export interface OnlineSessionRow {
  id: number; title: string; description: string | null; classId: number; className: string; roomId: number | null; roomTitle: string | null; roomActive: boolean | null;
  subject: { id: number; title: string } | null; teacher: { id: number; name: string } | null;
  startsAt: string; endsAt: string; tehran: { date: string; startTime: string; endTime: string };
  platform: OnlinePlatform; platformLabel: string | null; status: OnlineSessionStatus; phase: OnlineSessionPhase;
  cancelReason: string | null;
  /** decided by the SERVER (status, time window, teacher, room): the pages only show it, they never recompute it */
  joinOpensAt?: string; canJoin?: boolean;
}

/** What the teacher / student join URL answers (only inside the entry window). Private: kept only while the dialog is open. */
export interface OnlineJoinInfo { sessionId: number; title: string; platform: OnlinePlatform; platformLabel: string | null; joinUrl: string; accessNote: string | null; personalized?: boolean; closesAt: string }

/** Class choices for the filters / forms, taken from the online-classes API itself (so ONLINE_SESSIONS_VIEW is enough). */
export interface OnlineClassOption { id: number; name: string; gradeLevel: number; academicYear: string; rooms: { id: number; platform: OnlinePlatform; platformLabel: string | null; title: string }[] }
export interface OnlineSessionOptions {
  classes: OnlineClassOption[];
  /** only when the request names a class: the teachers who may teach it and the subjects usable for its grade */
  teachers: { id: number; name: string }[] | null;
  subjects: { id: number; title: string }[] | null;
}
/** Create: the room is chosen by id (an ACTIVE room of the same class). Date is the Tehran day "2026-11-12", times "08:00". */
export interface OnlineSessionCreate { title: string; description?: string | null; classId: number; roomId: number; subjectId?: number | null; teacherId: number; date: string; startTime: string; endTime: string }
/** Edit: only what changed (the class never changes; the link / password live in the room and are not editable here). */
export interface OnlineSessionUpdate { title?: string; description?: string | null; roomId?: number; subjectId?: number | null; teacherId?: number; date?: string; startTime?: string; endTime?: string }
/** A teacher who is busy in another session at the same time. Only a warning: the session is saved anyway. */
export interface OnlineSessionWarning { type: "TEACHER_OVERLAP"; sessionId: number; title: string; className: string; teacherName: string | null; startsAt: string; endsAt: string }
export interface OnlineSessionSaved { session: { id: number; title: string }; warnings: OnlineSessionWarning[] }

// ---- Video library (recorded lessons hosted on Aparat) ----
/** What teacher / admin see. A student gets the same fields WITHOUT teacherId, teacherName and isPublished. */
export interface LessonVideo {
  id: number; title: string; description: string | null; aparatHash: string;
  embedUrl: string; watchUrl: string; isPublished: boolean;
  classId: number; className: string; subjectId: number; subjectTitle: string;
  teacherId: number | null; teacherName: string | null; createdAt: string; updatedAt: string;
}
export type StudentLessonVideo = Omit<LessonVideo, "teacherId" | "teacherName" | "isPublished">;
/** `aparat` = the Aparat link, the official embed code (iframe) or the video id. The server keeps only the id. */
export interface LessonVideoInput { title: string; description?: string | null; classId: number; subjectId: number; aparat: string; isPublished?: boolean }
export interface VideoAdminOptionClass { id: number; name: string; subjects: { id: number; title: string; teacherId: number | null; teacherName: string | null }[] }

/** One academic grade of the school («پایه»): the admin defines the list; `level` is the stable internal code other data refers to. */
export interface GradeLevelItem { id: number; level: number; name: string; sortOrder: number; isActive: boolean }
export interface AdminGradeLevel extends GradeLevelItem { usage: { classes: number; students: number; subjects: number; enrollments: number } }

/** Subject categories (real Subject data) of online classes / videos: each lesson with its item count + items with no lesson. */
export interface SubjectCategories { subjects: { id: number; title: string; total: number; upcoming?: number; done?: number }[]; unassigned: number; total: number }

/** Site features: what the PRODUCT OWNER hid / switched off for a role (GET /panel/features). The school admin has no screen for it; the server enforces it on every request. */
export interface FeatureFlags { hidden: string[]; disabled: string[] }
