import React, { useEffect, useState } from 'react';
import { Download, FileBarChart2, FileSpreadsheet, FileText } from 'lucide-react';
import { adminService } from '../../services/adminService';
import type { ClassItem } from '../../types';
import { Button, Card, EmptyState, Input, LoadingScreen, Select } from '../../components/ui';

export const ReportsPage: React.FC = () => {
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [reportType, setReportType] = useState('daily');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(new Date().toISOString().slice(0, 10));
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<{ headers: string[]; rows: string[][]; total: number } | null>(null);

  useEffect(() => {
    void adminService.listClasses().then((r) => setClasses(r.classes || []));
  }, []);

  const params = {
    report_type: reportType,
    start_date: startDate,
    end_date: endDate,
    class_id: classId || undefined,
    section_id: sectionId || undefined,
  };

  const runReport = async () => {
    setLoading(true);
    try {
      const res = await adminService.getReport(params);
      setReport(res);
    } finally {
      setLoading(false);
    }
  };

  const selectedClass = classes.find((c) => c.id === classId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Reports & Exports</h1>
        <p className="text-sm text-slate-500">Generate daily, weekly, monthly, class-wise, section-wise, and teacher activity reports.</p>
      </div>

      <Card className="p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <Select label="Report Type" value={reportType} onChange={(e) => setReportType(e.target.value)}>
            <option value="daily">Daily Attendance</option>
            <option value="weekly">Weekly Attendance</option>
            <option value="monthly">Monthly Attendance</option>
            <option value="class">Class-wise</option>
            <option value="section">Section-wise</option>
            <option value="student">Student-wise</option>
            <option value="activity">Teacher Activity</option>
          </Select>
          <Input label="Start Date" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          <Input label="End Date" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          <Select label="Class" value={classId} onChange={(e) => { setClassId(e.target.value); setSectionId(''); }}>
            <option value="">All Classes</option>
            {classes.map((c) => <option key={c.id} value={c.id}>Class {c.name}</option>)}
          </Select>
          <Select label="Section" value={sectionId} onChange={(e) => setSectionId(e.target.value)} disabled={!classId}>
            <option value="">All Sections</option>
            {(selectedClass?.sections || []).map((s) => <option key={s.id} value={s.id}>Section {s.name}</option>)}
          </Select>
        </div>

        <div className="flex flex-wrap gap-2 pt-2">
          <Button onClick={runReport} loading={loading} className="bg-indigo-600 hover:bg-indigo-700">
            <FileBarChart2 className="h-4 w-4" /> Generate Report
          </Button>
          <Button variant="secondary" onClick={() => void adminService.exportReport(params, 'csv')}>
            <FileSpreadsheet className="h-4 w-4" /> Export CSV
          </Button>
          <Button variant="secondary" onClick={() => void adminService.exportReport(params, 'pdf')}>
            <FileText className="h-4 w-4" /> Export PDF
          </Button>
        </div>
      </Card>

      <Card className="overflow-hidden">
        {loading ? (
          <LoadingScreen />
        ) : !report ? (
          <EmptyState
            icon={<Download className="h-6 w-6" />}
            title="Ready to generate"
            description="Choose a report type and date range above, then click Generate Report or export directly to CSV/PDF."
          />
        ) : report.rows.length === 0 ? (
          <EmptyState
            icon={<FileBarChart2 className="h-6 w-6" />}
            title="No records in selected range"
            description="Try expanding your date range or removing class/section filters."
          />
        ) : (
          <div className="overflow-x-auto">
            <div className="px-5 py-3 border-b border-slate-100 text-xs text-slate-500">
              Showing {report.rows.length} of {report.total} records
            </div>
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  {report.headers.map((h) => <th key={h} className="px-4 py-3 whitespace-nowrap">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    {row.map((cell, ci) => <td key={ci} className="px-4 py-2.5 text-xs whitespace-nowrap">{cell || '—'}</td>)}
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
