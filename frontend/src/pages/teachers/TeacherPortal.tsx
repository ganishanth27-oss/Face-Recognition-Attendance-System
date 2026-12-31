import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  History,
  LayoutDashboard,
  ScanFace,
  Users,
} from 'lucide-react';
import { Link, Route, Routes } from 'react-router-dom';
import { PortalLayout, type NavItem } from '../../components/layout/PortalLayout';
import { Badge, Button, Card, EmptyState, LoadingScreen, StatCard, StatusBadge } from '../../components/ui';
import { teacherService } from '../../services/teacherService';
import { formatActionLabel, formatDateTime } from '../../utils/cn';
import { TeacherStudents } from './TeacherStudents';
import { FaceRegistrationPage } from './FaceRegistrationPage';
import { TakeAttendancePage } from './TakeAttendancePage';
import { AttendanceHistoryPage } from './AttendanceHistoryPage';

const navItems: NavItem[] = [
  { to: '/teachers', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" />, end: true },
  { to: '/teachers/students', label: 'Students', icon: <Users className="h-4 w-4" /> },
  { to: '/teachers/face-registration', label: 'Face Registration', icon: <ScanFace className="h-4 w-4" /> },
  { to: '/teachers/take-attendance', label: 'Take Attendance', icon: <CalendarCheck className="h-4 w-4" /> },
  { to: '/teachers/history', label: 'History & Corrections', icon: <History className="h-4 w-4" /> },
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
      setError(err?.message || 'Failed to load teacher dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <LoadingScreen label="Loading teacher dashboard..." />;
  if (error) return <Card className="p-6 bg-rose-50 border-rose-200 text-rose-700 text-sm">{error}</Card>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Welcome, {data?.teacher_name}</h1>
          <p className="text-sm text-slate-500">Attendance overview for {data?.date}</p>
        </div>
        <div className="flex gap-2">
          <Link to="/teachers/students">
            <Button variant="secondary" size="sm">Add Student</Button>
          </Link>
          <Link to="/teachers/take-attendance">
            <Button size="sm" className="bg-teal-600 hover:bg-teal-700">
              <CalendarCheck className="h-4 w-4" /> Take Attendance
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Assigned Classes"
          value={data?.assignments.length ?? 0}
          icon={<BookOpen className="h-5 w-5" />}
          accent="bg-teal-50 text-teal-700"
        />
        <StatCard
          title="Total Students"
          value={data?.total_students ?? 0}
          icon={<Users className="h-5 w-5" />}
          accent="bg-blue-50 text-blue-700"
        />
        <StatCard
          title="Faces Registered"
          value={`${data?.face_registered_count ?? 0}/${data?.total_students ?? 0}`}
          icon={<ScanFace className="h-5 w-5" />}
          accent="bg-emerald-50 text-emerald-700"
        />
        <StatCard
          title="Sessions Today"
          value={data?.sessions_today.length ?? 0}
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="bg-amber-50 text-amber-700"
        />
      </div>

      <Card className="p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-3">Your Assigned Classes & Sections</h2>
        {!data?.assignments.length ? (
          <p className="text-xs text-slate-500">No classes assigned yet. Contact your administrator.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {data.assignments.map((a, idx) => (
              <Badge key={idx} tone="emerald">
                Class {a.classes?.name} — Section {a.sections?.name}
              </Badge>
            ))}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Today’s Attendance Sessions</h2>
          {!data?.sessions_today.length ? (
            <EmptyState
              icon={<CalendarCheck className="h-6 w-6" />}
              title="No sessions started today"
              description="Click Take Attendance to run Stage 1 through Stage 4."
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
            <EmptyState
              icon={<ClipboardList className="h-6 w-6" />}
              title="No recent activity"
              description="Your student updates and attendance actions will appear here."
            />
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
      <Route path="students" element={<TeacherStudents />} />
      <Route path="face-registration" element={<FaceRegistrationPage />} />
      <Route path="take-attendance" element={<TakeAttendancePage />} />
      <Route path="history" element={<AttendanceHistoryPage />} />
    </Routes>
  </PortalLayout>
);
