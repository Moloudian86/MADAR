import { Navigate, Route, Routes } from "react-router-dom";
import PanelLayout from "./components/panel/PanelLayout";
import { PanelRedirect, PermissionGate, RequireAuth, RoleGate } from "./components/panel/RoleGate";
import Layout from "./components/layout/Layout";
import About from "./pages/About";
import ChangePassword from "./pages/ChangePassword";
import ComingSoon from "./pages/ComingSoon";
import Contact from "./pages/Contact";
import Enrollment from "./pages/Enrollment";
import Events from "./pages/Events";
import Facilities from "./pages/Facilities";
import Gallery from "./pages/Gallery";
import Home from "./pages/Home";
import Login from "./pages/Login";
import News from "./pages/News";
import NewsDetail from "./pages/NewsDetail";
import AdminDashboard from "./pages/panel/admin/AdminDashboard";
import AdminEnrollments from "./pages/panel/admin/AdminEnrollments";
import AdminMessages from "./pages/panel/admin/AdminMessages";
import { AdminParents, AdminStudents } from "./pages/panel/admin/AdminDirectory";
import AdminNews from "./pages/panel/admin/AdminNews";
import AdminEvents from "./pages/panel/admin/AdminEvents";
import AdminGallery from "./pages/panel/admin/AdminGallery";
import AdminFacilities from "./pages/panel/admin/AdminFacilities";
import AdminHomepage from "./pages/panel/admin/AdminHomepage";
import AdminSubjects from "./pages/panel/admin/AdminSubjects";
import { ExamDetailPage, ExamsPage } from "./pages/panel/shared/ExamPages";
import AdminExams from "./pages/panel/admin/AdminExams";
import AdminOnlineClasses from "./pages/panel/admin/AdminOnlineClasses";
import TeacherOnlineClasses from "./pages/panel/teacher/TeacherOnlineClasses";
import StudentOnlineClasses from "./pages/panel/student/StudentOnlineClasses";
import AdminVideoLibrary from "./pages/panel/admin/AdminVideoLibrary";
import TeacherVideoLibrary from "./pages/panel/teacher/TeacherVideoLibrary";
import StudentVideoLibrary from "./pages/panel/student/StudentVideoLibrary";
import TeacherExams from "./pages/panel/teacher/TeacherExams";
import TeacherExamDetail from "./pages/panel/teacher/TeacherExamDetail";
import AdminSchedule from "./pages/panel/admin/AdminSchedule";
import AdminClasses from "./pages/panel/admin/AdminClasses";
import AdminGradeLevels from "./pages/panel/admin/AdminGradeLevels";
import AdminStaff, { AdminPermissions } from "./pages/panel/admin/AdminStaff";
import AccountPassword from "./pages/panel/account/AccountPassword";
import AccountProfile from "./pages/panel/account/AccountProfile";
import ParentScope from "./pages/panel/ParentScope";
import {
  AnnouncementsPage, AttendancePage, GradesPage, HomeworkDetailPage, HomeworkPage, ProfilePage, ReportCardPage, SchedulePage,
} from "./pages/panel/shared/StudentPages";
import StudentScope from "./pages/panel/StudentScope";
import TeacherAttendance from "./pages/panel/teacher/TeacherAttendance";
import TeacherClasses from "./pages/panel/teacher/TeacherClasses";
import TeacherGrades from "./pages/panel/teacher/TeacherGrades";
import TeacherHomework from "./pages/panel/teacher/TeacherHomework";
import TeacherSchedule from "./pages/panel/teacher/TeacherSchedule";
import Staff from "./pages/Staff";

/** The pages a student sees, and a parent sees for his child. Both scopes provide the data. */
const studentPages = (
  <>
    <Route index element={<ProfilePage />} />
    <Route path="schedule" element={<SchedulePage />} />
    <Route path="grades" element={<GradesPage />} />
    <Route path="report-card" element={<ReportCardPage />} />
    <Route path="homework" element={<HomeworkPage />} />
    <Route path="homework/:id" element={<HomeworkDetailPage />} />
    <Route path="attendance" element={<AttendancePage />} />
    <Route path="announcements" element={<AnnouncementsPage />} />
    {/* the old internal «پیام‌ها» page is removed for student and parent: the address goes back to their home */}
    <Route path="messages" element={<Navigate to=".." replace />} />
    <Route path="exams" element={<ExamsPage />} />
    <Route path="exams/:id" element={<ExamDetailPage />} />
  </>
);

export default function App() {
  return (
    <Routes>
      {/* Public website */}
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="about" element={<About />} />
        <Route path="staff" element={<Staff />} />
        <Route path="facilities" element={<Facilities />} />
        <Route path="news" element={<News />} />
        <Route path="news/:slug" element={<NewsDetail />} />
        <Route path="events" element={<Events />} />
        <Route path="gallery" element={<Gallery />} />
        <Route path="contact" element={<Contact />} />
        <Route path="enrollment" element={<Enrollment />} />
        <Route path="login" element={<Login />} />
        <Route path="change-password" element={<ChangePassword />} />
        <Route path="*" element={<ComingSoon />} />
      </Route>

      {/* Private panels: must be logged in, and each role only gets its own folder */}
      <Route path="panel" element={<RequireAuth><PanelLayout /></RequireAuth>}>
        <Route index element={<PanelRedirect />} />

        {/* ADMIN and STAFF share the admin area; each page needs its own permission (the server checks it again) */}
        <Route path="admin" element={<RoleGate role={["ADMIN", "STAFF"]} />}>
          <Route index element={<AdminDashboard />} />
          <Route element={<PermissionGate permission="ENROLLMENTS_VIEW" />}><Route path="enrollments" element={<AdminEnrollments />} /></Route>
          <Route element={<PermissionGate permission="STUDENTS_VIEW" />}><Route path="students" element={<AdminStudents />} /></Route>
          <Route element={<PermissionGate permission="CLASSES_VIEW" />}><Route path="grade-levels" element={<AdminGradeLevels />} /><Route path="classes" element={<AdminClasses />} /></Route>
          <Route element={<PermissionGate permission="SCHEDULE_VIEW" />}><Route path="schedule" element={<AdminSchedule />} /></Route>
          <Route element={<PermissionGate permission="SUBJECTS_VIEW" />}><Route path="subjects" element={<AdminSubjects />} /></Route>
          <Route element={<PermissionGate permission="EXAMS_VIEW" />}><Route path="exams" element={<AdminExams />} /></Route>
          <Route element={<PermissionGate permission="ONLINE_SESSIONS_VIEW" />}><Route path="online-classes" element={<AdminOnlineClasses />} /></Route>
          <Route element={<PermissionGate permission="VIDEO_LIBRARY_VIEW" />}><Route path="video-library" element={<AdminVideoLibrary />} /></Route>
          <Route element={<PermissionGate permission="PARENTS_VIEW" />}><Route path="parents" element={<AdminParents />} /></Route>
          <Route element={<PermissionGate permission="STAFF_VIEW" />}><Route path="staff" element={<AdminStaff />} /></Route>
          <Route element={<PermissionGate permission="NEWS_VIEW" />}><Route path="news" element={<AdminNews />} /></Route>
          <Route element={<PermissionGate permission={["EVENTS_CREATE", "EVENTS_EDIT", "EVENTS_DELETE"]} />}><Route path="events" element={<AdminEvents />} /></Route>
          <Route element={<PermissionGate permission={["GALLERY_CREATE", "GALLERY_EDIT", "GALLERY_DELETE"]} />}><Route path="gallery" element={<AdminGallery />} /></Route>
          <Route element={<PermissionGate permission="FACILITIES_VIEW" />}><Route path="facilities" element={<AdminFacilities />} /></Route>
          <Route element={<PermissionGate permission="MESSAGES_VIEW" />}><Route path="messages" element={<AdminMessages />} /></Route>
          <Route element={<PermissionGate permission="HOMEPAGE_VIEW" />}><Route path="homepage" element={<AdminHomepage />} /></Route>
          <Route element={<RoleGate role="ADMIN" />}><Route path="permissions" element={<AdminPermissions />} /></Route>
        </Route>

        {/* every logged-in role: my account + change password */}
        <Route path="account" element={<AccountProfile />} />
        <Route path="account/password" element={<AccountPassword />} />

        <Route path="teacher" element={<RoleGate role="TEACHER" />}>
          <Route index element={<TeacherClasses />} />
          <Route path="attendance" element={<TeacherAttendance />} />
          <Route path="grades" element={<TeacherGrades />} />
          <Route path="homework" element={<TeacherHomework />} />
          <Route path="schedule" element={<TeacherSchedule />} />
          <Route path="exams" element={<TeacherExams />} />
          <Route path="online-classes" element={<TeacherOnlineClasses />} />
          <Route path="video-library" element={<TeacherVideoLibrary />} />
          <Route path="exams/:id" element={<TeacherExamDetail />} />
        </Route>

        <Route path="student" element={<RoleGate role="STUDENT" />}>
          <Route element={<StudentScope />}>{studentPages}</Route>
          <Route path="online-classes" element={<StudentOnlineClasses />} />
          <Route path="video-library" element={<StudentVideoLibrary />} />
        </Route>

        <Route path="parent" element={<RoleGate role="PARENT" />}>
          <Route element={<ParentScope />}>
            {studentPages}
            <Route path="online-classes" element={<StudentOnlineClasses />} />
            <Route path="video-library" element={<StudentVideoLibrary />} />
            <Route path="tuition" element={<Navigate to=".." replace />} />
          </Route>
        </Route>
      </Route>
    </Routes>
  );
}
