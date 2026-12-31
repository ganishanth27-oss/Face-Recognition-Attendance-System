import React, { useCallback, useEffect, useState } from 'react';
import { Edit3, History } from 'lucide-react';
import { teacherService } from '../../services/teacherService';
import type { AttendanceSession, AttendanceStatus } from '../../types';
import { Button, Card, EmptyState, LoadingScreen, Modal, Select, StatusBadge } from '../../components/ui';

export const AttendanceHistoryPage: React.FC = () => {
  const [sessions, setSessions] = useState<AttendanceSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeSession, setActiveSession] = useState<AttendanceSession | null>(null);
  const [records, setRecords] = useState<any[]>([]);
  const [correcting, setCorrecting] = useState<any | null>(null);
  const [newStatus, setNewStatus] = useState<AttendanceStatus>('present');
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await teacherService.attendanceHistory();
      setSessions(res.sessions || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openSession = async (s: AttendanceSession) => {
    const res = await teacherService.sessionDetail(s.id);
    setActiveSession(res.session);
    setRecords(res.records || []);
  };

  const submitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correcting) return;
    await teacherService.correctAttendance({
      student_id: correcting.student_id,
      attendance_record_id: correcting.id,
      new_status: newStatus,
      reason,
    });
    setFeedback(`Corrected ${correcting.students?.full_name} → ${newStatus}. Admin notified in real time.`);
    setCorrecting(null);
    setReason('');
    if (activeSession) void openSession(activeSession);
    void load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Attendance History & Manual Corrections</h1>
        <p className="text-sm text-slate-500">Every manual modification requires a reason and is immediately logged for the Admin.</p>
      </div>

      {feedback && (
        <div className="px-4 py-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
          {feedback}
        </div>
      )}

      <Card className="overflow-hidden">
        {loading ? (
          <LoadingScreen />
        ) : sessions.length === 0 ? (
          <EmptyState
            icon={<History className="h-6 w-6" />}
            title="No attendance history yet"
            description="Completed and in-progress attendance stages will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3">Class / Section</th>
                  <th className="px-5 py-3">Stage</th>
                  <th className="px-5 py-3">Counts (P/A/Pend)</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sessions.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono text-xs">{s.attendance_date}</td>
                    <td className="px-5 py-3 font-semibold">{s.classes?.name} — {s.sections?.name}</td>
                    <td className="px-5 py-3 text-xs">{s.attendance_stages?.name}</td>
                    <td className="px-5 py-3 text-xs">
                      <span className="text-emerald-700 font-semibold">{s.present_count}</span> /{' '}
                      <span className="text-rose-700 font-semibold">{s.absent_count}</span> /{' '}
                      <span className="text-amber-700 font-semibold">{s.pending_count}</span>
                    </td>
                    <td className="px-5 py-3"><StatusBadge status={s.status} /></td>
                    <td className="px-5 py-3 text-right">
                      <Button size="sm" variant="secondary" onClick={() => void openSession(s)}>
                        View / Correct
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={!!activeSession}
        onClose={() => setActiveSession(null)}
        title={`Session Details — ${activeSession?.attendance_date} (${activeSession?.attendance_stages?.name})`}
        maxWidth="max-w-2xl"
      >
        <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
          {records.map((r) => (
            <div key={r.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
              <div>
                <p className="font-semibold text-slate-900">
                  #{r.students?.roll_number} {r.students?.full_name}
                </p>
                <div className="flex items-center gap-2 mt-0.5">
                  <StatusBadge status={r.status} />
                  {r.is_manually_modified && <span className="text-[11px] text-amber-700">Manually modified</span>}
                </div>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setCorrecting(r);
                  setNewStatus(r.status);
                }}
              >
                <Edit3 className="h-3.5 w-3.5" /> Correct
              </Button>
            </div>
          ))}
        </div>
      </Modal>

      <Modal open={!!correcting} onClose={() => setCorrecting(null)} title={`Manual Correction — ${correcting?.students?.full_name}`}>
        <form onSubmit={submitCorrection} className="space-y-4">
          <p className="text-xs text-slate-500">
            Previous Status: <strong className="uppercase">{correcting?.status}</strong>
          </p>
          <Select label="New Status" value={newStatus} onChange={(e) => setNewStatus(e.target.value as AttendanceStatus)}>
            <option value="present">Present</option>
            <option value="absent">Absent</option>
            <option value="late">Late</option>
            <option value="excused">Excused</option>
          </Select>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Reason for Modification (required)</span>
            <textarea
              required
              minLength={3}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Facial injury prevented recognition; verified in person."
              className="w-full rounded-lg border border-slate-200 p-3 text-sm focus:outline-none focus:ring-2 focus:ring-teal-200"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCorrecting(null)}>Cancel</Button>
            <Button type="submit" className="bg-teal-600 hover:bg-teal-700">Save Correction & Notify Admin</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
