import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  BookOpen,
  Building2,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileBarChart2,
  LayoutDashboard,
  Radio,
  Settings,
  Trash2,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import { Route, Routes } from 'react-router-dom';
import { PortalLayout, type NavItem } from '../../components/layout/PortalLayout';
import { Badge, Card, EmptyState, LoadingScreen, StatCard } from '../../components/ui';
import { adminService } from '../../services/adminService';
import { useRealtimeAdmin } from '../../hooks/useRealtimeAdmin';
import type { ActivityLog, NotificationItem } from '../../types';
import { formatActionLabel, formatDateTime } from '../../utils/cn';
import { TeacherManagement } from './TeacherManagement';
import { ClassSectionManagement } from './ClassSectionManagement';
import { DepartmentsSubjectsPage } from './DepartmentsSubjectsPage';
import { StudentManagement } from './StudentManagement';
import { AttendanceMonitoring } from './AttendanceMonitoring';
import { TeacherActivityLogs } from './TeacherActivityLogs';
import { ReportsPage } from './ReportsPage';
import { SystemSettingsPage } from './SystemSettingsPage';

const navItems: NavItem[] = [
  { to: '/admin', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" />, end: true },
  { to: '/admin/departments', label: 'Departments & Subjects', icon: <Building2 className="h-4 w-4" /> },
  { to: '/admin/teachers', label: 'Faculty', icon: <UserCheck className="h-4 w-4" /> },
  { to: '/admin/classes', label: 'Courses & Sections', icon: <BookOpen className="h-4 w-4" /> },
  { to: '/admin/students', label: 'Students', icon: <Users className="h-4 w-4" /> },
  { to: '/admin/attendance', label: 'Attendance Monitor', icon: <CalendarCheck className="h-4 w-4" /> },
  { to: '/admin/activity', label: 'Activity Logs', icon: <Activity className="h-4 w-4" /> },
  { to: '/admin/reports', label: 'Reports & Export', icon: <FileBarChart2 className="h-4 w-4" /> },
  { to: '/admin/settings', label: 'Sessions & Settings', icon: <Settings className="h-4 w-4" /> },
];

const AdminOverview: React.FC = () => {
  const [data, setData] = useState<Awaited<ReturnType<typeof adminService.dashboard>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await adminService.dashboard();
      setData(res);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeAdmin({
    onActivity: () => void load(),
    onAttendanceChange: () => void load(),
    onStudentChange: () => void load(),
    onTeacherChange: () => void load(),
  });

  if (loading) return <LoadingScreen label="Loading admin dashboard..." />;
  if (error) {
    return (
      <Card className="p-6 border-rose-200 bg-rose-50 text-rose-700 text-sm">
        {error}
      </Card>
    );
  }

  const s = data?.stats;
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Admin Dashboard</h1>
          <p className="text-sm text-slate-500">Live overview for {data?.date}</p>
        </div>
        <Badge tone="indigo">Real-Time Sync Active</Badge>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total Students"
          value={s?.total_students ?? 0}
          icon={<Users className="h-5 w-5" />}
          accent="bg-indigo-50 text-indigo-600"
        />
        <StatCard
          title="Total Teachers"
          value={s?.total_teachers ?? 0}
          icon={<UserCheck className="h-5 w-5" />}
          accent="bg-blue-50 text-blue-600"
        />
        <StatCard
          title="Total Classes"
          value={s?.total_classes ?? 0}
          icon={<BookOpen className="h-5 w-5" />}
          accent="bg-violet-50 text-violet-600"
        />
        <StatCard
          title="Attendance %"
          value={`${s?.attendance_percentage ?? 0}%`}
          subtitle="Today's marked rate"
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="bg-emerald-50 text-emerald-600"
        />
        <StatCard
          title="Present Today"
          value={s?.present_today ?? 0}
          icon={<CalendarCheck className="h-5 w-5" />}
          accent="bg-emerald-50 text-emerald-600"
        />
        <StatCard
          title="Absent Today"
          value={s?.absent_today ?? 0}
          icon={<UserX className="h-5 w-5" />}
          accent="bg-rose-50 text-rose-600"
        />
        <StatCard
          title="Pending Sessions"
          value={s?.pending_sessions ?? 0}
          subtitle="In progress today"
          icon={<Clock className="h-5 w-5" />}
          accent="bg-amber-50 text-amber-600"
        />
        <StatCard
          title="Unread Alerts"
          value={s?.unread_notifications ?? 0}
          icon={<Bell className="h-5 w-5" />}
          accent="bg-slate-100 text-slate-700"
        />
      </div>

      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-slate-900">Recent Teacher Activities</h2>
          <span className="text-xs text-slate-400">Updates automatically</span>
        </div>
        {!data?.recent_activities?.length ? (
          <EmptyState
            icon={<ClipboardList className="h-6 w-6" />}
            title="No teacher activity yet"
            description="Actions such as student registrations, face updates, attendance submissions, and manual corrections will appear here live."
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {data.recent_activities.map((log: ActivityLog) => (
              <div key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-slate-800">
                    <span className="font-semibold">{log.actor_name || 'Teacher'}</span>{' '}
                    <span className="text-slate-500">{formatActionLabel(log.action).toLowerCase()}</span>
                    {log.student_name && (
                      <span className="text-slate-900 font-medium"> — {log.student_name}</span>
                    )}
                  </p>
                  {log.reason && (
                    <p className="text-xs text-amber-700 mt-0.5">Reason: {log.reason}</p>
                  )}
                </div>
                <span className="text-xs text-slate-400 shrink-0">{formatDateTime(log.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};

export const AdminPortal: React.FC = () => {
  const [unread, setUnread] = useState<NotificationItem[]>([]);
  const [showNotifs, setShowNotifs] = useState(false);

  const loadNotifs = useCallback(async () => {
    try {
      const res = await adminService.listNotifications();
      setUnread(res.notifications || []);
    } catch {
      // ignore if not configured
    }
  }, []);

  useEffect(() => {
    void loadNotifs();
  }, [loadNotifs]);

  const { connected } = useRealtimeAdmin({
    onNotification: (payload) => {
      if (payload?.new) {
        setUnread((prev) => [payload.new as NotificationItem, ...prev].slice(0, 50));
      }
    },
  });

  const unreadCount = unread.filter((n) => !n.is_read).length;

  const markRead = async (id: string) => {
    await adminService.markNotificationRead(id);
    setUnread((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
  };

  const deleteNotif = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await adminService.deleteNotification(id);
    setUnread((prev) => prev.filter((n) => n.id !== id));
  };

  const clearReadNotifs = async () => {
    await adminService.clearReadNotifications();
    setUnread((prev) => prev.filter((n) => !n.is_read));
  };

  return (
    <PortalLayout
      portalTitle="Admin Console"
      portalSubtitle="College Attendance ERP"
      loginPath="/admin/login"
      navItems={navItems}
      theme="admin"
      headerExtra={
        <div className="flex items-center gap-3 relative">
          <span
            className={`hidden sm:inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full ${
              connected ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
            }`}
          >
            <Radio className="h-3 w-3" />
            {connected ? 'Live' : 'Polling'}
          </span>
          <button
            onClick={() => setShowNotifs((v) => !v)}
            className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            title="Notifications"
          >
            <Bell className="h-5 w-5" />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 h-4 min-w-[16px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>
          {showNotifs && (
            <div className="absolute right-0 top-12 w-80 bg-white rounded-xl border border-slate-200 shadow-xl z-50 max-h-96 overflow-y-auto">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">Admin Notifications</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void clearReadNotifs()}
                    className="text-[11px] text-rose-600 hover:underline"
                  >
                    Clear read
                  </button>
                  <button
                    onClick={() => setShowNotifs(false)}
                    className="text-xs text-slate-400 hover:text-slate-600"
                  >
                    Close
                  </button>
                </div>
              </div>
              {unread.length === 0 ? (
                <p className="p-4 text-xs text-slate-400 text-center">No notifications yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {unread.slice(0, 15).map((n) => (
                    <div
                      key={n.id}
                      onClick={() => !n.is_read && void markRead(n.id)}
                      className={`p-3 cursor-pointer hover:bg-slate-50 flex items-start justify-between gap-2 ${!n.is_read ? 'bg-indigo-50/40' : ''}`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-800">{n.title}</p>
                        <p className="text-xs text-slate-600 mt-0.5">{n.message}</p>
                        <p className="text-[10px] text-slate-400 mt-1">{formatDateTime(n.created_at)}</p>
                      </div>
                      <button
                        onClick={(e) => void deleteNotif(n.id, e)}
                        className="p-1 text-slate-300 hover:text-rose-600 shrink-0"
                        title="Delete notification"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      }
    >
      <Routes>
        <Route index element={<AdminOverview />} />
        <Route path="departments" element={<DepartmentsSubjectsPage />} />
        <Route path="teachers" element={<TeacherManagement />} />
        <Route path="classes" element={<ClassSectionManagement />} />
        <Route path="students" element={<StudentManagement />} />
        <Route path="attendance" element={<AttendanceMonitoring />} />
        <Route path="activity" element={<TeacherActivityLogs />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="settings" element={<SystemSettingsPage />} />
      </Routes>
    </PortalLayout>
  );
};
