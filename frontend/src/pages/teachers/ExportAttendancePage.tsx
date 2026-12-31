import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { teacherService } from '../../services/teacherService';
import type { TeacherAssignment } from '../../types';
import { Button, Card, Input, Select } from '../../components/ui';

export const ExportAttendancePage: React.FC = () => {
  const [assignments, setAssignments] = useState<TeacherAssignment[]>([]);
  const [selectedPair, setSelectedPair] = useState('');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [statusFilter, setStatusFilter] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    void teacherService.listAssignments().then((res) => setAssignments(res.assignments || []));
  }, []);

  const handleExport = async (format: 'xlsx' | 'csv' | 'pdf') => {
    setBusy(format);
    setFeedback(null);
    try {
      const [class_id, section_id] = selectedPair ? selectedPair.split('::') : [undefined, undefined];
      await teacherService.exportAttendance({
        format,
        class_id,
        section_id,
        start_date: startDate,
        end_date: endDate,
        status: statusFilter || undefined,
      });
      setFeedback({ type: 'ok', text: `Downloaded ${format.toUpperCase()} attendance report successfully.` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || `Failed to export ${format.toUpperCase()} report.` });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Export Attendance</h1>
        <p className="text-sm text-slate-500">
          Export attendance records for your assigned courses and sections in Excel (.xlsx), CSV, or PDF format.
        </p>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg text-sm border ${
            feedback.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <Card className="p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Select label="Course / Semester & Section" value={selectedPair} onChange={(e) => setSelectedPair(e.target.value)}>
            <option value="">All My Assigned Sections</option>
            {assignments.map((a) => (
              <option key={`${a.class_id}::${a.section_id}`} value={`${a.class_id}::${a.section_id}`}>
                {a.classes?.name} — Section {a.sections?.name}
              </option>
            ))}
          </Select>
          <Input label="Start Date" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          <Input label="End Date" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          <Select label="Attendance Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="present">Present</option>
            <option value="absent">Absent</option>
            <option value="late">Late</option>
            <option value="excused">Excused</option>
            <option value="pending">Pending</option>
          </Select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
          <Button
            onClick={() => void handleExport('xlsx')}
            loading={busy === 'xlsx'}
            className="bg-emerald-600 hover:bg-emerald-700 py-3"
          >
            <FileSpreadsheet className="h-4 w-4" /> Export Excel (.xlsx)
          </Button>
          <Button
            variant="secondary"
            onClick={() => void handleExport('csv')}
            loading={busy === 'csv'}
            className="py-3"
          >
            <Download className="h-4 w-4" /> Export CSV (.csv)
          </Button>
          <Button
            onClick={() => void handleExport('pdf')}
            loading={busy === 'pdf'}
            className="bg-teal-600 hover:bg-teal-700 py-3"
          >
            <FileText className="h-4 w-4" /> Export PDF (.pdf)
          </Button>
        </div>
      </Card>
    </div>
  );
};
