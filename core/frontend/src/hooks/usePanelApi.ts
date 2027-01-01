import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiSend, apiUpload, uploadImage } from "../lib/api";
import { EventItem, Facility, GalleryImage } from "../types";
import {
  AdminNewsFull, AdminNewsRow, PermissionGroup, AdminTeacherRow, AdminStats, AttendanceStatus, NewAccount, ParentListRow, Permission, StaffRow, StudentListRow, ChildSummary, AdminSubject, ExamInput, ExamRow, HomeworkSubmissions, AdminClassDetail, ClassScheduleData, ScheduleSession, SessionInput, SubjectOption, AdminClassRow, ClassInput, ClassTeacherOption, ClassOption, ClassStudent, ContactMessageRow, EnrollmentApproval, EnrollmentRow, EnrollmentStatus, ExamType,
  ExamDetail, ExamSheets, QuestionInput, TeacherExamDetail, TeacherExamInput, AdminHomepage, AdminHomeStat, HomeStatInput, TeacherExamRow, TeacherQuestion, OnlinePlatform, OnlineRoomDetail, OnlineRoomInput, OnlineRoomRow, OnlineJoinInfo, OnlineRoomUpdate, SkyroomRoomOption, OnlineSessionCreate, OnlineSessionOptions, OnlineSessionRow, OnlineSessionSaved, OnlineSessionStatus, OnlineSessionUpdate, ExamQuestionResult, GradeSheetRow, GradeSheet, ClassTeachers, DescriptiveLevel, StudentOverview, SubjectCategories, FeatureFlags, TeacherClass, TeacherHomework, TeacherScheduleItem,
  LessonVideo, LessonVideoInput, StudentLessonVideo, VideoAdminOptionClass, GradeLevelItem, AdminGradeLevel,
} from "../panelTypes";
import type { Role } from "../panelTypes";

const get = <T,>(path: string) => api<T>(path).then((r) => r.data);

// ---- Student / parent ----
export const useStudentOverview = () =>
  useQuery({ queryKey: ["panel", "student", "overview"], queryFn: () => get<StudentOverview>("/panel/student/overview") });

export const useParentChildren = () =>
  useQuery({ queryKey: ["panel", "parent", "children"], queryFn: () => get<ChildSummary[]>("/panel/parent/children") });

export const useChildOverview = (childId: number | null) =>
  useQuery({
    queryKey: ["panel", "parent", "child", childId],
    queryFn: () => get<StudentOverview>(`/panel/parent/children/${childId}/overview`),
    enabled: childId !== null,
  });

// ---- Admin ----
export const useAdminStats = () => useQuery({ queryKey: ["panel", "admin", "stats"], queryFn: () => get<AdminStats>("/panel/admin/stats") });

export const useEnrollments = (p: { page: number; status: string }) =>
  useQuery({
    queryKey: ["panel", "admin", "enrollments", p],
    queryFn: () => api<EnrollmentRow[]>(`/enrollments?limit=10&page=${p.page}${p.status ? `&status=${p.status}` : ""}`),
    placeholderData: keepPreviousData,
  });

/**
 * Change the status of an enrollment request. With status APPROVED the server also creates the student account
 * and answers with `approval` (student code, one-time temporary password). classId / entryYear are optional.
 */
export function useUpdateEnrollment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; status: EnrollmentStatus; adminNote?: string; classId?: number | null; entryYear?: number | null }) =>
      apiSend<EnrollmentRow & { approval?: EnrollmentApproval }>("PATCH", `/enrollments/${v.id}/status`, {
        status: v.status,
        adminNote: v.adminNote || null,
        ...(v.status === "APPROVED" ? { classId: v.classId ?? null, entryYear: v.entryYear ?? null } : {}),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["panel", "admin"] }),
  });
}

/** Classes of one grade, for the "put the student in a class" choice while approving. */
export const useClassesOfGrade = (gradeLevel: number) =>
  useQuery({
    queryKey: ["panel", "admin", "classes", gradeLevel],
    queryFn: () => get<ClassOption[]>(`/panel/admin/classes?gradeLevel=${gradeLevel}`),
  });

export const useContactMessages = (page: number) =>
  useQuery({
    queryKey: ["panel", "admin", "messages", page],
    queryFn: () => api<{ messages: ContactMessageRow[]; unread: number }>(`/contact?limit=10&page=${page}`),
    placeholderData: keepPreviousData,
  });

export function useMarkMessageRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; isRead: boolean }) => apiSend("PATCH", `/contact/${v.id}/read`, { isRead: v.isRead }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["panel", "admin"] }),
  });
}

// ---- Admin: staff, teachers, students, parents ----
export const useStaff = () => useQuery({ queryKey: ["panel", "admin", "staff"], queryFn: () => get<StaffRow[]>("/panel/admin/staff") });

const refreshAdmin = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: ["panel", "admin"] });

export function useCreateStaff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { firstName: string; lastName: string; phone: string; position: string; role: "STAFF" | "TEACHER"; permissions?: Permission[]; nationalCode?: string }) =>
      apiSend<NewAccount>("POST", "/panel/admin/staff", v),
    onSuccess: () => refreshAdmin(qc),
  });
}
export function useCreateTeacherAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { teacherId: number; phone: string; nationalCode?: string }) => apiSend<NewAccount>("POST", `/panel/admin/staff/teachers/${v.teacherId}/account`, { phone: v.phone, ...(v.nationalCode ? { nationalCode: v.nationalCode } : {}) }),
    onSuccess: () => refreshAdmin(qc),
  });
}
export function useUpdateStaff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { userId: number; firstName: string; lastName: string; phone: string; position: string; nationalCode?: string; resetPasswordToNationalCode?: boolean }) => {
      const { userId, ...body } = v;
      return apiSend<StaffRow>("PATCH", `/panel/admin/staff/${userId}`, body);
    },
    onSuccess: () => refreshAdmin(qc),
  });
}
export function useSetStaffActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { userId: number; isActive: boolean }) => apiSend<StaffRow>("PATCH", `/panel/admin/staff/${v.userId}/status`, { isActive: v.isActive }),
    onSuccess: () => refreshAdmin(qc),
  });
}
export function useSetStaffPermissions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { userId: number; permissions: Permission[] }) => apiSend<StaffRow>("PATCH", `/panel/admin/staff/${v.userId}/permissions`, { permissions: v.permissions }),
    onSuccess: () => refreshAdmin(qc),
  });
}

export const useAdminStudents = (p: { page: number; search: string; unassigned?: boolean }) =>
  useQuery({
    queryKey: ["panel", "admin", "students", p],
    queryFn: () => api<StudentListRow[]>(`/panel/admin/students?limit=15&page=${p.page}${p.search ? `&search=${encodeURIComponent(p.search)}` : ""}${p.unassigned ? "&unassigned=true" : ""}`),
    placeholderData: keepPreviousData,
  });
/** Admin only: the parent's national code = his login name. The server never resets a password that the parent chose himself. */
export function useSetParentNationalCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; nationalCode: string }) => apiSend<{ passwordSetToNationalCode: boolean }>("PATCH", `/panel/admin/parents/${v.id}/national-code`, { nationalCode: v.nationalCode }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["panel", "admin", "parents"] }),
  });
}
export const useAdminParents = (p: { page: number; search: string }) =>
  useQuery({
    queryKey: ["panel", "admin", "parents", p],
    queryFn: () => api<ParentListRow[]>(`/panel/admin/parents?limit=15&page=${p.page}${p.search ? `&search=${encodeURIComponent(p.search)}` : ""}`),
    placeholderData: keepPreviousData,
  });

// ---- Teacher ----
export const useTeacherClasses = () => useQuery({ queryKey: ["panel", "teacher", "classes"], queryFn: () => get<TeacherClass[]>("/panel/teacher/classes") });
export const useTeacherSchedule = () => useQuery({ queryKey: ["panel", "teacher", "schedule"], queryFn: () => get<TeacherScheduleItem[]>("/panel/teacher/schedule") });

export const useClassStudents = (classId: number | null) =>
  useQuery({ queryKey: ["panel", "teacher", "students", classId], queryFn: () => get<ClassStudent[]>(`/panel/teacher/classes/${classId}/students`), enabled: classId !== null });

export const useClassAttendance = (classId: number | null, date: string) =>
  useQuery({
    queryKey: ["panel", "teacher", "attendance", classId, date],
    queryFn: () => get<{ studentId: number; status: AttendanceStatus; note: string | null }[]>(`/panel/teacher/classes/${classId}/attendance?date=${date}`),
    enabled: classId !== null,
  });

export function useSaveAttendance(classId: number | null, date: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (records: { studentId: number; status: AttendanceStatus }[]) =>
      apiSend("PUT", `/panel/teacher/classes/${classId}/attendance`, { date, records }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["panel", "teacher", "attendance", classId, date] }),
  });
}

export const useClassGrades = (classId: number | null, subjectId: number | null, term: number) =>
  useQuery({
    queryKey: ["panel", "teacher", "grades", classId, subjectId, term],
    queryFn: () => get<GradeSheet>(`/panel/teacher/classes/${classId}/grades?subjectId=${subjectId}&term=${term}`),
    enabled: classId !== null && subjectId !== null,
  });

export function useSaveGrade() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { studentId: number; subjectId: number; term: number; examType: ExamType; score: number }) => apiSend("PUT", "/panel/teacher/grades", v),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["panel", "teacher", "grades"] }),
  });
}

/** All changed scores of one class / subject / term in one request (score null = delete a saved hand-entered score). */
export function useSaveGradesBatch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { classId: number; subjectId: number; term: number; changes: { studentId: number; examType: ExamType; score: number | null; level: DescriptiveLevel | null }[] }) =>
      apiSend<{ saved: number; deleted: number }>("PUT", "/panel/teacher/grades/batch", v),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["panel", "teacher", "grades"] }),
  });
}

export const useTeacherHomeworks = () => useQuery({ queryKey: ["panel", "teacher", "homeworks"], queryFn: () => get<TeacherHomework[]>("/panel/teacher/homeworks") });

const refreshHomework = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: ["panel"] });

export function useCreateHomework() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { classId: number; subjectId: number; title: string; description?: string; dueDate: string; requiresSubmission?: boolean }) => apiSend<{ id: number }>("POST", "/panel/teacher/homeworks", v),
    onSuccess: () => refreshHomework(qc),
  });
}

export function useUpdateHomework() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; body: { title?: string; description?: string | null; dueDate?: string; isActive?: boolean; requiresSubmission?: boolean } }) => apiSend("PATCH", `/panel/teacher/homeworks/${v.id}`, v.body),
    onSuccess: () => refreshHomework(qc),
  });
}

export function useDeleteHomework() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiSend("DELETE", `/panel/teacher/homeworks/${id}`),
    onSuccess: () => refreshHomework(qc),
  });
}

/** The teacher's attachment: `file` = a new file, `null` = remove the current one. */
export function useHomeworkAttachment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: number; file: File | null }) => {
      if (v.file === null) return apiSend("DELETE", `/panel/teacher/homeworks/${v.id}/attachment`);
      const form = new FormData();
      form.append("file", v.file);
      return apiUpload("PUT", `/panel/teacher/homeworks/${v.id}/attachment`, form);
    },
    onSuccess: () => refreshHomework(qc),
  });
}

export const useHomeworkSubmissions = (id: number | null) =>
  useQuery({ queryKey: ["panel", "teacher", "homework-submissions", id], queryFn: () => get<HomeworkSubmissions>(`/panel/teacher/homeworks/${id}/submissions`), enabled: id !== null });

/** The student's answer (a file and / or a short note). */
export function useSubmitHomework() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; note: string; file: File | null }) => {
      const form = new FormData();
      if (v.file) form.append("file", v.file);
      form.append("note", v.note);
      return apiUpload("PUT", `/panel/student/homeworks/${v.id}/submission`, form);
    },
    onSuccess: () => refreshHomework(qc),
  });
}

/** The student deletes his own answer (file included). */
export function useDeleteSubmission() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: number) => apiSend<null>("DELETE", `/panel/student/homeworks/${id}/submission`), onSuccess: () => refreshHomework(qc) });
}

// ---- Exams: student / parent ----
/** One exam for the student (own route) or the parent (the child's route). */
export const useExamDetail = (examId: number | null, childId: number | null) =>
  useQuery({
    queryKey: ["panel", "exam-detail", childId, examId],
    queryFn: () => get<ExamDetail>(childId ? `/panel/parent/children/${childId}/exams/${examId}` : `/panel/student/exams/${examId}`),
    enabled: examId !== null,
  });

export function useSubmitChoices() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; answers: { questionId: number; optionId: number | null }[] }) => apiSend<ExamDetail>("POST", `/panel/student/exams/${v.id}/submit`, { answers: v.answers }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["panel"] }),
  });
}

export function useSubmitExamFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; file: File }) => {
      const form = new FormData();
      form.append("file", v.file);
      return apiUpload<ExamDetail>("PUT", `/panel/student/exams/${v.id}/file`, form);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["panel"] }),
  });
}

// ---- Exams: teacher ----
const refreshExams = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: ["panel"] });
export const useTeacherExamDetail = (id: number | null) =>
  useQuery({ queryKey: ["panel", "teacher", "exam", id], queryFn: () => get<TeacherExamDetail>(`/panel/teacher/exams/${id}`), enabled: id !== null });
export const useExamSheets = (id: number | null) =>
  useQuery({ queryKey: ["panel", "teacher", "exam-sheets", id], queryFn: () => get<ExamSheets>(`/panel/teacher/exams/${id}/submissions`), enabled: id !== null });
export const useExamStudentResult = (id: number, studentId: number | null) =>
  useQuery({ queryKey: ["panel", "teacher", "exam-result", id, studentId], queryFn: () => get<{ questions: ExamQuestionResult[] }>(`/panel/teacher/exams/${id}/submissions/${studentId}`), enabled: studentId !== null });

export function useCreateTeacherExam() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (body: TeacherExamInput) => apiSend<{ id: number }>("POST", "/panel/teacher/exams", body), onSuccess: () => refreshExams(qc) });
}
export function useUpdateTeacherExam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; body: Partial<Omit<TeacherExamInput, "classId" | "subjectId">> }) => apiSend("PATCH", `/panel/teacher/exams/${v.id}`, v.body),
    onSuccess: () => refreshExams(qc),
  });
}
export function useDeleteTeacherExam() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: number) => apiSend<null>("DELETE", `/panel/teacher/exams/${id}`), onSuccess: () => refreshExams(qc) });
}
export function useSaveQuestion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { examId: number; questionId?: number; body: QuestionInput }) =>
      v.questionId ? apiSend<TeacherQuestion>("PATCH", `/panel/teacher/exams/${v.examId}/questions/${v.questionId}`, v.body) : apiSend<TeacherQuestion>("POST", `/panel/teacher/exams/${v.examId}/questions`, v.body),
    onSuccess: () => refreshExams(qc),
  });
}
export function useDeleteQuestion() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (v: { examId: number; questionId: number }) => apiSend<null>("DELETE", `/panel/teacher/exams/${v.examId}/questions/${v.questionId}`), onSuccess: () => refreshExams(qc) });
}
export function useReorderQuestions() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (v: { examId: number; ids: number[] }) => apiSend("PUT", `/panel/teacher/exams/${v.examId}/questions-order`, { ids: v.ids }), onSuccess: () => refreshExams(qc) });
}

// ---- Admin: content (news, events, teacher profiles). Every change refreshes the public site's data too. ----
const refreshContent = (qc: ReturnType<typeof useQueryClient>) =>
  Promise.all(["panel", "news", "events", "teachers", "gallery", "facilities"].map((k) => qc.invalidateQueries({ queryKey: [k] })));

export type NewsInput = { title: string; slug?: string; summary: string; content: string; imageUrl: string | null; author: string; categoryId: number; status: "PUBLISHED" | "DRAFT" };

export const useAdminNews = (p: { page: number; status: "" | "PUBLISHED" | "DRAFT"; search: string }) =>
  useQuery({
    queryKey: ["panel", "admin", "news", p],
    queryFn: () => api<AdminNewsRow[]>(`/news/admin/all?limit=10&page=${p.page}${p.status ? `&status=${p.status}` : ""}${p.search ? `&search=${encodeURIComponent(p.search)}` : ""}`),
    placeholderData: keepPreviousData,
  });
export const fetchAdminNews = (id: number) => get<AdminNewsFull>(`/news/admin/${id}`);
export function useSaveNews() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: number; body: Partial<NewsInput> }) =>
      v.id ? apiSend<AdminNewsRow>("PATCH", `/news/${v.id}`, v.body) : apiSend<AdminNewsRow>("POST", "/news", v.body),
    onSuccess: () => refreshContent(qc),
  });
}
export function useDeleteNews() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: number) => apiSend<null>("DELETE", `/news/${id}`), onSuccess: () => refreshContent(qc) });
}

export type EventInput = { title: string; description: string; imageUrl: string | null; eventDate: string; startTime: string; location: string; categoryId: number };
export const useAdminEvents = (page: number) =>
  useQuery({ queryKey: ["panel", "admin", "events", page], queryFn: () => api<EventItem[]>(`/events?limit=10&page=${page}`), placeholderData: keepPreviousData });
export function useSaveEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: number; body: EventInput }) =>
      v.id ? apiSend<EventItem>("PATCH", `/events/${v.id}`, v.body) : apiSend<EventItem>("POST", "/events", v.body),
    onSuccess: () => refreshContent(qc),
  });
}
export function useDeleteEvent() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: number) => apiSend<null>("DELETE", `/events/${id}`), onSuccess: () => refreshContent(qc) });
}

export type TeacherInput = Omit<AdminTeacherRow, "id" | "hasAccount">;
export const useAdminTeachers = () => useQuery({ queryKey: ["panel", "admin", "teacher-profiles"], queryFn: () => get<AdminTeacherRow[]>("/teachers/admin/all") });
export function useSaveTeacher() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: number; body: Partial<TeacherInput> }) =>
      v.id ? apiSend<AdminTeacherRow>("PATCH", `/teachers/${v.id}`, v.body) : apiSend<AdminTeacherRow>("POST", "/teachers", v.body),
    onSuccess: () => refreshContent(qc),
  });
}
export function useDeleteTeacher() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: number) => apiSend<null>("DELETE", `/teachers/${id}`), onSuccess: () => refreshContent(qc) });
}

// ---- Admin: classes ----
export const useAdminClasses = () => useQuery({ queryKey: ["panel", "admin", "classes", "all"], queryFn: () => get<AdminClassRow[]>("/panel/admin/classes") });
export const useClassDetail = (id: number | null) =>
  useQuery({ queryKey: ["panel", "admin", "class", id], queryFn: () => get<AdminClassDetail>(`/panel/admin/classes/${id}`), enabled: id !== null });
export const useClassTeachers = (id: number | null) =>
  useQuery({ queryKey: ["panel", "admin", "classTeachersOf", id], queryFn: () => get<ClassTeachers>(`/panel/admin/classes/${id}/teachers`), enabled: id !== null });
export function useSaveClassTeachers() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; assignments: { subjectId: number; teacherId: number | null }[] }) => apiSend<ClassTeachers>("PUT", `/panel/admin/classes/${v.id}/teachers`, { assignments: v.assignments }),
    onSuccess: (_d, v) => qc.invalidateQueries({ queryKey: ["panel", "admin", "classTeachersOf", v.id] }),
  });
}
export function useHomeroomAllSubjects() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiSend<ClassTeachers>("POST", `/panel/admin/classes/${id}/teachers/homeroom-all`, {}),
    onSuccess: (_d, id) => qc.invalidateQueries({ queryKey: ["panel", "admin", "classTeachersOf", id] }),
  });
}
export const useClassTeacherOptions = () => useQuery({ queryKey: ["panel", "admin", "classTeachers"], queryFn: () => get<ClassTeacherOption[]>("/panel/admin/classes/teachers") });
export function useSaveClass() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: number; input: Partial<ClassInput> }) => v.id ? apiSend<AdminClassRow>("PATCH", `/panel/admin/classes/${v.id}`, v.input) : apiSend<AdminClassRow>("POST", "/panel/admin/classes", v.input),
    onSuccess: () => refreshAdmin(qc),
  });
}
export function useDeleteClass() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: number) => apiSend<null>("DELETE", `/panel/admin/classes/${id}`), onSuccess: () => refreshAdmin(qc) });
}
/** classId = null takes the student out of his class. Also refreshes what the student sees. */
export function useMoveStudent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { studentId: number; classId: number | null }) => apiSend<{ id: number; classId: number | null; className: string | null }>("PATCH", `/panel/admin/students/${v.studentId}/class`, { classId: v.classId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["panel"] }),
  });
}

// ---- Admin: weekly timetable of a class ----
export const useClassSchedule = (classId: number | null) =>
  useQuery({ queryKey: ["panel", "admin", "schedule", classId], queryFn: () => get<ClassScheduleData>(`/panel/admin/classes/${classId}/schedule`), enabled: classId !== null });
export const useScheduleSubjects = () => useQuery({ queryKey: ["panel", "admin", "scheduleSubjects"], queryFn: () => get<SubjectOption[]>("/panel/admin/schedule/subjects") });
/** Every panel shows the same rows, so after a change ALL panel queries are refreshed. */
export function useSaveSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { classId: number; id?: number; input: Partial<SessionInput> }) =>
      v.id ? apiSend<ScheduleSession>("PATCH", `/panel/admin/schedule/${v.id}`, v.input) : apiSend<ScheduleSession>("POST", `/panel/admin/classes/${v.classId}/schedule`, v.input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["panel"] }),
  });
}
export function useDeleteSession() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: number) => apiSend<null>("DELETE", `/panel/admin/schedule/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ["panel"] }) });
}

// ---- Admin: gallery and facilities (ADMIN only on the server) ----
export type GalleryInput = { title: string; description: string | null; imageUrl: string; categoryId: number; sortOrder: number };
export const useAdminGallery = (page: number) =>
  useQuery({ queryKey: ["panel", "admin", "gallery", page], queryFn: () => api<GalleryImage[]>(`/gallery?limit=12&page=${page}`), placeholderData: keepPreviousData });
export function useSaveGalleryImage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: number; body: GalleryInput }) => v.id ? apiSend<GalleryImage>("PUT", `/gallery/${v.id}`, v.body) : apiSend<GalleryImage>("POST", "/gallery", v.body),
    onSuccess: () => refreshContent(qc),
  });
}
export function useDeleteGalleryImage() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: number) => apiSend<null>("DELETE", `/gallery/${id}`), onSuccess: () => refreshContent(qc) });
}

export type AdminFacility = Facility & { sortOrder: number; isActive: boolean };
export type FacilityInput = { title: string; description: string; icon: string | null; imageUrl: string | null; sortOrder: number; isActive: boolean };
export const useAdminFacilities = () => useQuery({ queryKey: ["panel", "admin", "facilities"], queryFn: () => get<AdminFacility[]>("/facilities/admin/all") });
export function useSaveFacility() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: number; body: FacilityInput }) => v.id ? apiSend<AdminFacility>("PUT", `/facilities/${v.id}`, v.body) : apiSend<AdminFacility>("POST", "/facilities", v.body),
    onSuccess: () => Promise.all([refreshContent(qc), qc.invalidateQueries({ queryKey: ["panel", "admin", "facilities"] })]),
  });
}
export function useDeleteFacility() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: number) => apiSend<null>("DELETE", `/facilities/${id}`), onSuccess: () => Promise.all([refreshContent(qc), qc.invalidateQueries({ queryKey: ["panel", "admin", "facilities"] })]) });
}

// ---- Admin: subjects and exams ----
const refreshAll = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: ["panel"] });
export const useAdminSubjects = () => useQuery({ queryKey: ["panel", "admin", "subjects"], queryFn: () => get<AdminSubject[]>("/panel/admin/subjects") });
export function useSaveSubject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: number; body: { title?: string; gradeLevel?: number | null; isActive?: boolean } }) =>
      v.id ? apiSend<AdminSubject>("PATCH", `/panel/admin/subjects/${v.id}`, v.body) : apiSend<AdminSubject>("POST", "/panel/admin/subjects", v.body),
    onSuccess: () => refreshAll(qc),
  });
}
export const useAdminExams = (classId: number | null) =>
  useQuery({ queryKey: ["panel", "admin", "exams", classId], queryFn: () => get<ExamRow[]>(`/panel/admin/exams${classId ? `?classId=${classId}` : ""}`) });
export function useSaveExam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: number; body: Partial<ExamInput> }) =>
      v.id ? apiSend<ExamRow>("PATCH", `/panel/admin/exams/${v.id}`, v.body) : apiSend<ExamRow>("POST", "/panel/admin/exams", v.body),
    onSuccess: () => refreshAll(qc),
  });
}
export function useDeleteExam() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: number) => apiSend<null>("DELETE", `/panel/admin/exams/${id}`), onSuccess: () => refreshAll(qc) });
}
export const useTeacherExams = () => useQuery({ queryKey: ["panel", "teacher", "exams"], queryFn: () => get<TeacherExamRow[]>("/panel/teacher/exams") });

// ---- Permissions catalogue ----
/** All permission names with their Persian labels, in groups. The server owns this list, so a new permission shows up here by itself. */
export const usePermissionCatalogue = () =>
  useQuery({ queryKey: ["panel", "permissions"], queryFn: () => get<PermissionGroup[]>("/panel/admin/permissions"), staleTime: Infinity });

// ---- Homepage management (Task 19A API) ----
const HOME = "/panel/admin/homepage";
/** After any change: the admin screen AND the public pages read the new data. */
const refreshHomepage = (qc: ReturnType<typeof useQueryClient>) =>
  Promise.all(["homepage", "school-info", "statistics", "brand"].map((k) => qc.invalidateQueries({ queryKey: [k] })).concat(qc.invalidateQueries({ queryKey: ["panel", "admin", "homepage"] })));

export const useAdminHomepage = () => useQuery({ queryKey: ["panel", "admin", "homepage"], queryFn: () => get<AdminHomepage>(HOME), retry: false });

/** file: uploaded with the existing /uploads first, then its address is saved. */
export function useSetHeroImage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => apiSend<{ heroImageUrl: string | null }>("PUT", `${HOME}/image`, { imageUrl: await uploadImage(file) }),
    onSuccess: () => refreshHomepage(qc),
  });
}
export function useResetHeroImage() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => apiSend<{ heroImageUrl: null }>("DELETE", `${HOME}/image`), onSuccess: () => refreshHomepage(qc) });
}
export function useSaveHomeStat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: number; body: HomeStatInput }) => v.id ? apiSend<AdminHomeStat>("PATCH", `${HOME}/stats/${v.id}`, v.body) : apiSend<AdminHomeStat>("POST", `${HOME}/stats`, v.body),
    onSuccess: () => refreshHomepage(qc),
  });
}
export function useDeleteHomeStat() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: number) => apiSend<null>("DELETE", `${HOME}/stats/${id}`), onSuccess: () => refreshHomepage(qc) });
}
/** ids = ALL statistics in the new order */
export function useReorderHomeStats() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (ids: number[]) => apiSend<AdminHomeStat[]>("PUT", `${HOME}/stats/order`, { ids }), onSuccess: () => refreshHomepage(qc) });
}

// ---- Admin: online classes (fixed rooms + sessions). Uses the existing /panel/admin/online-rooms, /online-sessions and /online-session-options ----
const qs = (o: Record<string, string | number | boolean | null | undefined>) => {
  const p = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => { if (v !== null && v !== undefined && v !== "") p.set(k, String(v)); });
  const t = p.toString();
  return t ? `?${t}` : "";
};

export const useOnlineOptions = () =>
  useQuery({ queryKey: ["panel", "admin", "online", "options"], queryFn: () => get<OnlineSessionOptions>("/panel/admin/online-session-options") });

export const useOnlineRooms = (p: { page: number; classId: number | null; platform: OnlinePlatform | ""; active: "" | "true" | "false" }) =>
  useQuery({
    queryKey: ["panel", "admin", "online", "rooms", p],
    queryFn: () => api<OnlineRoomRow[]>(`/panel/admin/online-rooms${qs({ limit: 12, page: p.page, classId: p.classId, platform: p.platform, isActive: p.active })}`),
    placeholderData: keepPreviousData,
  });

/** One room. With `enabled` false nothing is requested (the private link is fetched only when the editor is open and the user may edit). */
export const useOnlineRoom = (id: number | null, enabled: boolean) =>
  useQuery({
    queryKey: ["panel", "admin", "online", "room", id],
    queryFn: () => get<OnlineRoomDetail>(`/panel/admin/online-rooms/${id}`),
    enabled: enabled && id !== null,
    gcTime: 0, // the private link is not kept in memory after the editor closes
  });

/** Loaded on demand (a click), because it asks the Skyroom service. The server shows the exact reason when it refuses. */
export const loadSkyroomRooms = () => get<SkyroomRoomOption[]>("/panel/admin/skyroom/rooms");

export function useSaveOnlineRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: number; create?: OnlineRoomInput; update?: OnlineRoomUpdate }) =>
      v.id ? apiSend<OnlineRoomDetail>("PATCH", `/panel/admin/online-rooms/${v.id}`, v.update) : apiSend<OnlineRoomDetail>("POST", "/panel/admin/online-rooms", v.create),
    onSuccess: () => refreshAdmin(qc),
  });
}

/** Switch a room on / off. Switching off is sent WITHOUT confirmUpcoming: a room with sessions to come must stay on (the server refuses). */
export function useSetOnlineRoomActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; active: boolean }) => apiSend<OnlineRoomDetail>("POST", `/panel/admin/online-rooms/${v.id}/${v.active ? "activate" : "deactivate"}`, v.active ? undefined : {}),
    onSuccess: () => refreshAdmin(qc),
  });
}

/** Subject filter of the sessions lists: a subject id, or UNASSIGNED (-1) = sessions with no subject. */
const subjectQs = (s?: number | null) => (s === -1 ? { noSubject: "true" } : { subjectId: s ?? null });

/** The subject categories (real subjects + counts) of an area; `path` = ".../subject-categories". Keys start with `keyPrefix` so the usual refresh of that area also refreshes the counts. */
export const useSubjectCategories = (keyPrefix: string[], path: string, classId?: number | null, enabled = true) =>
  useQuery({ queryKey: [...keyPrefix, "categories", path, classId ?? null], queryFn: () => get<SubjectCategories>(`${path}${qs({ classId })}`), enabled });

export const useOnlineSessions = (p: { page: number; classId: number | null; status: OnlineSessionStatus | ""; subjectId?: number | null }) =>
  useQuery({
    queryKey: ["panel", "admin", "online", "sessions", p],
    queryFn: () => api<OnlineSessionRow[]>(`/panel/admin/online-sessions${qs({ limit: 12, page: p.page, classId: p.classId, status: p.status, ...subjectQs(p.subjectId) })}`),
    placeholderData: keepPreviousData,
  });

/** Teachers and subjects usable for one class (from the same online-classes options API; ONLINE_SESSIONS_VIEW is enough). */
export const useOnlineClassLists = (classId: number) =>
  useQuery({
    queryKey: ["panel", "admin", "online", "options", classId],
    queryFn: () => get<OnlineSessionOptions>(`/panel/admin/online-session-options?classId=${classId}`),
    enabled: classId > 0,
  });

export function useSaveOnlineSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: number; create?: OnlineSessionCreate; update?: OnlineSessionUpdate }) =>
      v.id ? apiSend<OnlineSessionSaved>("PATCH", `/panel/admin/online-sessions/${v.id}`, v.update) : apiSend<OnlineSessionSaved>("POST", "/panel/admin/online-sessions", v.create),
    onSuccess: () => refreshAdmin(qc),
  });
}

/** Cancel keeps the session (status CANCELLED + reason); nothing is deleted. */
export function useCancelOnlineSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; reason: string }) => apiSend("POST", `/panel/admin/online-sessions/${v.id}/cancel`, { reason: v.reason }),
    onSuccess: () => refreshAdmin(qc),
  });
}

export function useCompleteOnlineSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiSend("POST", `/panel/admin/online-sessions/${id}/complete`),
    onSuccess: () => refreshAdmin(qc),
  });
}

// ---- Teacher: his own online sessions (the server limits the list to his sessions) ----
export const useTeacherOnlineSessions = (p: { page: number; classId: number | null; status: OnlineSessionStatus | ""; from: string; order: "asc" | "desc"; subjectId?: number | null }) =>
  useQuery({
    queryKey: ["panel", "teacher", "online-sessions", p],
    queryFn: () => api<OnlineSessionRow[]>(`/panel/teacher/online-sessions${qs({ limit: 10, page: p.page, classId: p.classId, status: p.status, from: p.from, order: p.order, ...subjectQs(p.subjectId) })}`),
    placeholderData: keepPreviousData,
  });

/** Asks the server for the link of ONE session. It answers only inside the entry window; a mutation keeps nothing in the query cache. */
export const useJoinTeacherOnlineSession = () =>
  useMutation({ mutationFn: (id: number) => get<OnlineJoinInfo>(`/panel/teacher/online-sessions/${id}/join`) });

// ---- Student: the online sessions of the class he sits in. The server reads the class from his account; nothing is sent to choose it ----
/** `childId` set = the parent's read-only view of that child's sessions (the server checks the parent↔child link). */
export const studentBase = (childId?: number | null) => (childId ? `/panel/parent/children/${childId}` : "/panel/student");
export const useStudentOnlineSessions = (p: { page: number; status: OnlineSessionStatus | ""; from: string; order: "asc" | "desc"; subjectId?: number | null }, childId?: number | null) =>
  useQuery({
    queryKey: ["panel", "student", "online-sessions", childId ?? null, p],
    queryFn: () => api<OnlineSessionRow[]>(`${studentBase(childId)}/online-sessions${qs({ limit: 10, page: p.page, status: p.status, from: p.from, order: p.order, ...subjectQs(p.subjectId) })}`),
    placeholderData: keepPreviousData,
  });

export const useJoinStudentOnlineSession = () =>
  useMutation({ mutationFn: (id: number) => get<OnlineJoinInfo>(`/panel/student/online-sessions/${id}/join`) });

// ---- Video library (Aparat) ----
const refreshVideos = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: ["panel", "videos"] });

export const useVideoOptions = () => useQuery({ queryKey: ["panel", "videos", "options"], queryFn: () => get<VideoAdminOptionClass[]>("/panel/admin/video-library/options") });
export const useAdminVideos = (f: { classId: number | null; teacherId: number | null; subjectId: number | null; status: "" | "true" | "false"; q: string }) =>
  useQuery({
    queryKey: ["panel", "videos", "admin", f],
    queryFn: () => {
      const p = new URLSearchParams();
      if (f.classId) p.set("classId", String(f.classId));
      if (f.teacherId) p.set("teacherId", String(f.teacherId));
      if (f.subjectId) p.set("subjectId", String(f.subjectId));
      if (f.status) p.set("isPublished", f.status);
      if (f.q.trim()) p.set("q", f.q.trim());
      return get<LessonVideo[]>(`/panel/admin/video-library?${p}`);
    },
  });
export const useTeacherVideos = () => useQuery({ queryKey: ["panel", "videos", "teacher"], queryFn: () => get<LessonVideo[]>("/panel/teacher/video-library") });
export const useStudentVideos = (childId?: number | null) => useQuery({ queryKey: ["panel", "videos", "student", childId ?? null], queryFn: () => get<StudentLessonVideo[]>(`${studentBase(childId)}/video-library`) });

/** `base` = "/panel/admin/video-library" or "/panel/teacher/video-library" */
export function useSaveVideo(base: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: number; body: Partial<LessonVideoInput> }) => (v.id ? apiSend<LessonVideo>("PATCH", `${base}/${v.id}`, v.body) : apiSend<LessonVideo>("POST", base, v.body)),
    onSuccess: () => refreshVideos(qc),
  });
}
export function useDeleteVideo(base: string) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: number) => apiSend("DELETE", `${base}/${id}`), onSuccess: () => refreshVideos(qc) });
}

// ---- Academic grades («پایه»): one dynamic list from the database, used by every form and label ----
/** The public list (also inactive grades, flagged): names for labels everywhere, and the choices of the forms. */
export const useGradeLevels = () => useQuery({ queryKey: ["grade-levels", "public"], queryFn: () => get<GradeLevelItem[]>("/grade-levels"), staleTime: 60_000 });
/** level -> name, e.g. gradeName(3) = «سوم». Empty while the list loads; the number itself for a level nobody knows. */
export function useGradeLabel() {
  const { data } = useGradeLevels();
  return (level: number | null | undefined): string => (level == null || !data ? "" : data.find((g) => g.level === level)?.name ?? String(level));
}
/** The grades a NEW class / subject / enrollment may use (active ones), plus the one it already has even if it was deactivated since. */
export function useGradeChoices(keepLevel?: number | null) {
  const { data, ...rest } = useGradeLevels();
  return { ...rest, data: data?.filter((g) => g.isActive || g.level === keepLevel) };
}
export const useAdminGradeLevels = () => useQuery({ queryKey: ["grade-levels", "admin"], queryFn: () => get<AdminGradeLevel[]>("/panel/admin/grade-levels") });
const refreshGrades = (qc: ReturnType<typeof useQueryClient>) => qc.invalidateQueries({ queryKey: ["grade-levels"] });
export function useSaveGradeLevel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id?: number; body: { name?: string; isActive?: boolean } }) => v.id ? apiSend<GradeLevelItem>("PATCH", `/panel/admin/grade-levels/${v.id}`, v.body) : apiSend<GradeLevelItem>("POST", "/panel/admin/grade-levels", v.body),
    onSuccess: () => refreshGrades(qc),
  });
}
export function useReorderGradeLevels() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (ids: number[]) => apiSend<GradeLevelItem[]>("PUT", "/panel/admin/grade-levels/order", { ids }), onSuccess: () => refreshGrades(qc) });
}
export function useDeleteGradeLevel() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: number) => apiSend<null>("DELETE", `/panel/admin/grade-levels/${id}`), onSuccess: () => refreshGrades(qc) });
}

/** What is hidden from the menu / switched off for the logged-in person's role (the server enforces the same on every request). */
export const useFeatureFlags = (enabled = true) =>
  useQuery({ queryKey: ["panel", "features"], queryFn: () => get<FeatureFlags>("/panel/features"), enabled, staleTime: 30_000, refetchOnWindowFocus: true });

