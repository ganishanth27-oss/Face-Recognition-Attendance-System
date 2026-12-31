import React, { useCallback, useEffect, useState } from 'react';
import { CalendarCheck, Edit3 } from 'lucide-react';
import { adminService } from '../../services/adminService';
import { useRealtimeAdmin } from '../../hooks/useRealtimeAdmin';
import type { AttendanceSession, AttendanceStage } from '../../types';
import { Card, EmptyState, Input, LoadingScreen, StatusBadge } from '../../components/ui';
import { formatDateTime } from '../../utils/cn';

export const AttendanceMonitoring: React.FC = () => {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [stages, setStages] = useState<AttendanceStage[]>([]);
  const [corrections, setCorrections] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminService.monitorAttendance({ attendance_date: date });
      setSessions(res.sessions || []);
      setStages(res.stages || []);
      setCorrections(res.recent_corrections || []);
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeAdmin({ onAttendanceChange: () => void load() });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Attendance Monitor</h1>
          <p className="text-sm text-slate-500">Live tracking across all four daily attendance stages and manual corrections.</p>
        </div>
        <div className="w-48">
          <Input label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>

      {/* Stages Overview */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {stages.map((st) => {
          const cnt = sessions.filter((s) => s.stage_id === st.id && s.status === 'completed').length;
          return (
            <Card key={st.id} className="p-4">
              <p className="text-xs font-bold text-indigo-600 uppercase">Stage {st.stage_number}</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5">{st.name}</p>
              <p className="text-xs text-slate-500 mt-1">
                {st.start_time.slice(0, 5)} – {st.end_time.slice(0, 5)} • {cnt} completed
              </p>
            </Card>
          );
        })}
      </div>

      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100">
          <h2 className="text-sm font-semibold text-slate-900">Sessions on {date}</h2>
        </div>
        {loading ? (
          <LoadingScreen />
        ) : sessions.length === 0 ? (
          <EmptyState
            icon={<CalendarCheck className="h-6 w-6" />}
            title="No attendance sessions recorded"
            description="When teachers start or complete attendance stages, they appear here in real time."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3">Class / Section</th>
                  <th className="px-5 py-3">Stage</th>
                  <th className="px-5 py-3">Teacher</th>
                  <th className="px-5 py-3">Present</th>
                  <th className="px-5 py-3">Absent</th>
                  <th className="px-5 py-3">Late/Exc</th>
                  <th className="px-5 py-3">Pending</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sessions.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-semibold text-slate-900">
                      {s.classes?.name} — {s.sections?.name}
                    </td>
                    <td className="px-5 py-3 text-xs">{s.attendance_stages?.name || 'Stage'}</td>
                    <td className="px-5 py-3 text-xs">{s.teachers?.full_name || '—'}</td>
                    <td className="px-5 py-3 font-semibold text-emerald-700">{s.present_count}</td>
                    <td className="px-5 py-3 font-semibold text-rose-700">{s.absent_count}</td>
                    <td className="px-5 py-3 text-xs text-slate-600">{s.late_count + s.excused_count}</td>
                    <td className="px-5 py-3 font-semibold text-amber-700">{s.pending_count}</td>
                    <td className="px-5 py-3"><StatusBadge status={s.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="p-5">
        <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2 mb-4">
          <Edit3 className="h-4 w-4 text-amber-600" />
          Recent Manual Corrections
        </h2>
        {corrections.length === 0 ? (
          <p className="text-xs text-slate-400">No manual attendance modifications logged yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {corrections.slice(0, 15).map((c) => (
              <div key={c.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-slate-800">{c.students?.full_name}</span>{' '}
                  <span className="text-slate-500">({c.previous_status} → {c.new_status}) by {c.teachers?.full_name || 'Teacher'}</span>
                  <p className="text-amber-700 mt-0.5">Reason: {c.reason}</p>
                </div>
                <span className="text-slate-400">{formatDateTime(c.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
