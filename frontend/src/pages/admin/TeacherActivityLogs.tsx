import React, { useCallback, useEffect, useState } from 'react';
import { Activity } from 'lucide-react';
import { adminService } from '../../services/adminService';
import { useRealtimeAdmin } from '../../hooks/useRealtimeAdmin';
import type { ActivityLog } from '../../types';
import { Badge, Card, EmptyState, LoadingScreen } from '../../components/ui';
import { formatActionLabel, formatDateTime } from '../../utils/cn';

export const TeacherActivityLogs: React.FC = () => {
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminService.listActivity({ limit: 150 });
      setLogs(res.logs || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeAdmin({ onActivity: () => void load() });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Real-Time Activity Logs</h1>
          <p className="text-sm text-slate-500">Complete audit stream of student registrations, face updates, attendance runs, and corrections.</p>
        </div>
        <Badge tone="emerald">Live Stream</Badge>
      </div>

      <Card className="overflow-hidden">
        {loading ? (
          <LoadingScreen />
        ) : logs.length === 0 ? (
          <EmptyState
            icon={<Activity className="h-6 w-6" />}
            title="No activities recorded"
            description="Teacher operations will stream here in real time."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3">Time</th>
                  <th className="px-5 py-3">Teacher</th>
                  <th className="px-5 py-3">Action</th>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-5 py-3">Class / Sec</th>
                  <th className="px-5 py-3">Details / Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 text-xs text-slate-500 whitespace-nowrap">{formatDateTime(log.created_at)}</td>
                    <td className="px-5 py-3 font-medium text-slate-900">{log.actor_name || '—'}</td>
                    <td className="px-5 py-3">
                      <Badge tone="indigo">{formatActionLabel(log.action)}</Badge>
                    </td>
                    <td className="px-5 py-3 text-xs">{log.student_name || '—'}</td>
                    <td className="px-5 py-3 text-xs">
                      {log.classes?.name ? `${log.classes.name} - ${log.sections?.name || ''}` : '—'}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600 max-w-xs">
                      {log.reason && <p className="text-amber-700 font-medium">Reason: {log.reason}</p>}
                      {log.previous_value && (
                        <span className="text-slate-400 mr-2">Prev: {JSON.stringify(log.previous_value)}</span>
                      )}
                      {log.new_value && <span>New: {JSON.stringify(log.new_value)}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
