import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  History,
  LayoutDashboard,
  ScanFace,
  User,
  Users,
  Video,
} from 'lucide-react';
import { Link, Route, Routes } from 'react-router-dom';
import { PortalLayout, type NavItem } from '../../components/layout/PortalLayout';
import { useAuth } from '../../contexts/AuthContext';
import { Badge, Button, Card, EmptyState, LoadingScreen, StatCard, StatusBadge } from '../../components/ui';
import { teacherService } from '../../services/teacherService';
import { formatActionLabel, formatDateTime } from '../../utils/cn';
import { TeacherStudents } from './TeacherStudents';
import { FaceRegistrationPage } from './FaceRegistrationPage';
import { TakeAttendancePage } from './TakeAttendancePage';
import { LiveClassAttendancePage } from './LiveClassAttendancePage';
import { AttendanceHistoryPage } from './AttendanceHistoryPage';
import { ExportAttendancePage } from './ExportAttendancePage';

const navItems: NavItem[] = [
  { to: '/teachers', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" />, end: true },
  { to: '/teachers/classes', label: 'My Classes', icon: <BookOpen className="h-4 w-4" /> },
  { to: '/teachers/students', label: 'My Students', icon: <Users className="h-4 w-4" /> },
  { to: '/teachers/face-registration', label: 'Face Registration', icon: <ScanFace className="h-4 w-4" /> },
  { to: '/teachers/live-attendance', label: 'Live Class Attendance', icon: <Video className="h-4 w-4" /> },
  { to: '/teachers/history', label: 'Attendance History', icon: <History className="h-4 w-4" /> },
  { to: '/teachers/corrections', label: 'Attendance Corrections', icon: <Edit3 className="h-4 w-4" /> },
  { to: '/teachers/export', label: 'Export Attendance', icon: <Download className="h-4 w-4" /> },
  { to: '/teachers/profile', label: 'Profile', icon: <User className="h-4 w-4" /> },
];

const TeacherOverview: React.FC = () => {
  const [data, setData] = useState<Awaited<ReturnType<typeof teacherService.dashboard>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await teacherService.dashboard();
      setData(res);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to load faculty dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <LoadingScreen label="Loading faculty dashboard..." />;
  if (error) return <Card className="p-6 bg-rose-50 border-rose-200 text-rose-700 text-sm">{error}</Card>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Welcome, {data?.teacher_name}</h1>
          <p className="text-sm text-slate-500">College attendance overview for {data?.date}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/teachers/students">
            <Button variant="secondary" size="sm">Add Student</Button>
          </Link>
          <Link to="/teachers/live-attendance">
            <Button size="sm" className="bg-teal-600 hover:bg-teal-700">
              <Video className="h-4 w-4" /> Start Class Attendance
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Assigned Sections" value={data?.assignments.length ?? 0} icon={<BookOpen className="h-5 w-5" />} accent="bg-teal-50 text-teal-700" />
        <StatCard title="Total Students" value={data?.total_students ?? 0} icon={<Users className="h-5 w-5" />} accent="bg-blue-50 text-blue-700" />
        <StatCard title="Faces Registered" value={`${data?.face_registered_count ?? 0}/${data?.total_students ?? 0}`} icon={<ScanFace className="h-5 w-5" />} accent="bg-emerald-50 text-emerald-700" />
        <StatCard title="Sessions Today" value={data?.sessions_today.length ?? 0} icon={<CheckCircle2 className="h-5 w-5" />} accent="bg-amber-50 text-amber-700" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Today’s Attendance Sessions</h2>
          {!data?.sessions_today.length ? (
            <EmptyState
              icon={<CalendarCheck className="h-6 w-6" />}
              title="No sessions started today"
              description="Open Live Class Attendance to run whole-class face recognition."
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {data.sessions_today.map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-800">
                      {s.classes?.name} — {s.sections?.name} • {s.attendance_stages?.name}
                    </p>
                    <p className="text-xs text-slate-500">
                      Present: {s.present_count} | Absent: {s.absent_count} | Pending: {s.pending_count}
                    </p>
                  </div>
                  <StatusBadge status={s.status} />
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Recent Activities</h2>
          {!data?.recent_activities.length ? (
            <EmptyState icon={<ClipboardList className="h-6 w-6" />} title="No recent activity" description="Your student updates and attendance actions will appear here." />
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recent_activities.map((log) => (
                <div key={log.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-semibold text-slate-800">{formatActionLabel(log.action)}</span>
                    {log.student_name && <span className="text-slate-600"> — {log.student_name}</span>}
                  </div>
                  <span className="text-slate-400">{formatDateTime(log.created_at)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};

const MyClassesView: React.FC = () => {
  const [assignments, setAssignments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    void teacherService.listAssignments().then((r) => setAssignments(r.assignments || [])).finally(() => setLoading(false));
  }, []);
  if (loading) return <LoadingScreen />;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">My Assigned Classes & Sections</h1>
        <p className="text-sm text-slate-500">Courses, semesters, and sections authorized by the College Administrator.</p>
      </div>
      {assignments.length === 0 ? (
        <Card><EmptyState icon={<BookOpen className="h-6 w-6" />} title="No assignments yet" description="Ask your administrator to assign courses and sections to your faculty account." /></Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {assignments.map((a, idx) => (
            <Card key={idx} className="p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">{a.classes?.name}</h3>
                <Badge tone="emerald">Section {a.sections?.name}</Badge>
              </div>
              <div className="flex gap-2">
                <Link to="/teachers/live-attendance" className="flex-1"><Button size="sm" className="w-full bg-teal-600 hover:bg-teal-700">Live Scan</Button></Link>
                <Link to="/teachers/students" className="flex-1"><Button size="sm" variant="secondary" className="w-full">Students</Button></Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

const FacultyProfileView: React.FC = () => {
  const { user } = useAuth();
  return (
    <div className="space-y-6 max-w-2xl">
      <h1 className="text-2xl font-bold text-slate-900">Faculty Profile</h1>
      <Card className="p-6 space-y-4">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 rounded-2xl bg-teal-600 text-white text-xl font-bold flex items-center justify-center">
            {user?.full_name?.charAt(0).toUpperCase() || 'F'}
          </div>
          <div>
            <p className="text-lg font-bold text-slate-900">{user?.full_name}</p>
            <p className="text-xs text-slate-500 font-mono">Login ID: {user?.login_id}</p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm pt-2 border-t border-slate-100">
          <div><p className="text-xs text-slate-400">Email</p><p className="font-medium text-slate-800">{user?.email || '—'}</p></div>
          <div><p className="text-xs text-slate-400">Mobile</p><p className="font-medium text-slate-800">{user?.mobile || '—'}</p></div>
          <div><p className="text-xs text-slate-400">Role</p><Badge tone="emerald">Faculty / Lecturer</Badge></div>
          <div><p className="text-xs text-slate-400">Account Status</p><Badge tone={user?.is_active ? 'emerald' : 'rose'}>{user?.is_active ? 'Active' : 'Inactive'}</Badge></div>
        </div>
      </Card>
    </div>
  );
};

export const TeacherPortal: React.FC = () => (
  <PortalLayout
    portalTitle="Faculty Desk"
    portalSubtitle="College Attendance & Face Scan"
    loginPath="/teachers/login"
    navItems={navItems}
    theme="teacher"
  >
    <Routes>
      <Route index element={<TeacherOverview />} />
      <Route path="classes" element={<MyClassesView />} />
      <Route path="students" element={<TeacherStudents />} />
      <Route path="face-registration" element={<FaceRegistrationPage />} />
      <Route path="live-attendance" element={<LiveClassAttendancePage />} />
      <Route path="take-attendance" element={<TakeAttendancePage />} />
      <Route path="history" element={<AttendanceHistoryPage />} />
      <Route path="corrections" element={<AttendanceHistoryPage />} />
      <Route path="export" element={<ExportAttendancePage />} />
      <Route path="profile" element={<FacultyProfileView />} />
    </Routes>
  </PortalLayout>
);
