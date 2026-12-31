import React, { useEffect, useState } from 'react';
import { CalendarCheck, CheckCircle2, Clock, History, LayoutDashboard, User, UserX } from 'lucide-react';
import { Route, Routes } from 'react-router-dom';
import { PortalLayout, type NavItem } from '../../components/layout/PortalLayout';
import { Badge, Button, Card, EmptyState, LoadingScreen, StatCard, StatusBadge } from '../../components/ui';
import { studentService } from '../../services/studentService';
import type { Student } from '../../types';
import { formatDateTime } from '../../utils/cn';

const navItems: NavItem[] = [
  { to: '/students', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" />, end: true },
  { to: '/students/history', label: 'Attendance History', icon: <History className="h-4 w-4" /> },
];

const StudentOverview: React.FC = () => {
  const [profile, setProfile] = useState<Student | null>(null);
  const [today, setToday] = useState<Awaited<ReturnType<typeof studentService.todayAttendance>> | null>(null);
  const [summary, setSummary] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      studentService.profile(),
      studentService.todayAttendance(),
      studentService.history('monthly'),
    ])
      .then(([p, t, h]) => {
        setProfile(p.student);
        setToday(t);
        setSummary(h.summary);
      })
      .catch((err) => setError(err?.message || 'Unable to load student portal.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingScreen label="Loading your attendance..." />;
  if (error) return <Card className="p-6 bg-rose-50 border-rose-200 text-rose-700 text-sm">{error}</Card>;

  return (
    <div className="space-y-6">
      {/* Student Identity Card */}
      <Card className="p-6 flex flex-col sm:flex-row items-start sm:items-center gap-5">
        {profile?.photo_url ? (
          <img
            src={profile.photo_url}
            alt={profile.full_name}
            className="h-20 w-20 rounded-2xl object-cover border-2 border-sky-100 shadow-sm"
          />
        ) : (
          <div className="h-20 w-20 rounded-2xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
            <User className="h-9 w-9" />
          </div>
        )}
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-slate-900">{profile?.full_name}</h1>
          <div className="flex flex-wrap gap-2 text-xs text-slate-600">
            <Badge tone="blue">Class {profile?.classes?.name} — Section {profile?.sections?.name}</Badge>
            <Badge tone="slate">Roll No: {profile?.roll_number}</Badge>
            <Badge tone="slate">Admission: {profile?.admission_number}</Badge>
          </div>
          <p className="text-xs text-slate-400 pt-1">Read-only view • Attendance cannot be edited by students.</p>
        </div>
      </Card>

      {/* Monthly Summary Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          title="Overall Attendance %"
          value={`${summary?.attendance_percentage ?? 0}%`}
          subtitle="Last 30 days"
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="bg-emerald-50 text-emerald-600"
        />
        <StatCard
          title="Present Days"
          value={summary?.present_days ?? 0}
          icon={<CalendarCheck className="h-5 w-5" />}
          accent="bg-sky-50 text-sky-600"
        />
        <StatCard
          title="Absent Days"
          value={summary?.absent_days ?? 0}
          icon={<UserX className="h-5 w-5" />}
          accent="bg-rose-50 text-rose-600"
        />
      </div>

      {/* Today's Four Attendance Stages */}
      <Card className="p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-slate-900">Today’s Attendance ({today?.date})</h2>
          <Badge tone="blue">4 Daily Stages</Badge>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {(today?.stages || []).map((st) => (
            <div key={st.stage_id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-sky-700">Stage {st.stage_number}</span>
                <StatusBadge status={st.status} />
              </div>
              <p className="text-sm font-semibold text-slate-900">{st.name}</p>
              <p className="text-xs text-slate-500 flex items-center gap-1">
                <Clock className="h-3 w-3" /> {st.start_time.slice(0, 5)} – {st.end_time.slice(0, 5)}
              </p>
              {st.marked_at && (
                <p className="text-[11px] text-slate-400">Marked: {formatDateTime(st.marked_at)}</p>
              )}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};

const StudentHistoryView: React.FC = () => {
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('monthly');
  const [data, setData] = useState<Awaited<ReturnType<typeof studentService.history>> | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    studentService
      .history(period)
      .then((res) => setData(res))
      .finally(() => setLoading(false));
  }, [period]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Attendance History</h1>
          <p className="text-sm text-slate-500">Filter your attendance by day, week, or month.</p>
        </div>
        <div className="flex gap-2">
          {(['daily', 'weekly', 'monthly'] as const).map((p) => (
            <Button
              key={p}
              size="sm"
              variant={period === p ? 'primary' : 'secondary'}
              className={period === p ? 'bg-sky-600 hover:bg-sky-700' : ''}
              onClick={() => setPeriod(p)}
            >
              {p.charAt(0).toUpperCase() + p.slice(1)}
            </Button>
          ))}
        </div>
      </div>

      {loading ? (
        <LoadingScreen />
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Card className="p-4 text-center"><p className="text-xs text-slate-500">Attendance %</p><p className="text-xl font-bold text-sky-700">{data?.summary.attendance_percentage ?? 0}%</p></Card>
            <Card className="p-4 text-center"><p className="text-xs text-slate-500">Present Days</p><p className="text-xl font-bold text-emerald-700">{data?.summary.present_days ?? 0}</p></Card>
            <Card className="p-4 text-center"><p className="text-xs text-slate-500">Absent Days</p><p className="text-xl font-bold text-rose-700">{data?.summary.absent_days ?? 0}</p></Card>
            <Card className="p-4 text-center"><p className="text-xs text-slate-500">Total Records</p><p className="text-xl font-bold text-slate-800">{data?.records.length ?? 0}</p></Card>
          </div>

          <Card className="overflow-hidden">
            {!data?.records.length ? (
              <EmptyState
                icon={<History className="h-6 w-6" />}
                title="No attendance records"
                description="No attendance has been marked in this period."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-5 py-3">Date</th>
                      <th className="px-5 py-3">Stage</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3">Marked At</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.records.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-3 font-mono text-xs">{r.attendance_date}</td>
                        <td className="px-5 py-3 text-xs">{r.attendance_stages?.name || 'Stage'}</td>
                        <td className="px-5 py-3"><StatusBadge status={r.status} /></td>
                        <td className="px-5 py-3 text-xs text-slate-500">{formatDateTime(r.marked_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
};

export const StudentPortal: React.FC = () => (
  <PortalLayout
    portalTitle="Student Portal"
    portalSubtitle="My Attendance Overview"
    loginPath="/students/login"
    navItems={navItems}
    theme="student"
  >
    <Routes>
      <Route index element={<StudentOverview />} />
      <Route path="history" element={<StudentHistoryView />} />
    </Routes>
  </PortalLayout>
);
