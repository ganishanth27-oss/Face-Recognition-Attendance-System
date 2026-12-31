import React, { useCallback, useEffect, useState } from 'react';
import { Archive, RotateCcw, ScanFace, Search, Trash2, Users } from 'lucide-react';
import { adminService } from '../../services/adminService';
import { useRealtimeAdmin } from '../../hooks/useRealtimeAdmin';
import type { ClassItem, Student } from '../../types';
import { Badge, Button, Card, ConfirmModal, EmptyState, LoadingScreen, Select } from '../../components/ui';

export const StudentManagement: React.FC = () => {
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [viewMode, setViewMode] = useState<'active' | 'archived'>('active');
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [deletingStudent, setDeletingStudent] = useState<Student | null>(null);
  const [restoringStudent, setRestoringStudent] = useState<Student | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, cRes] = await Promise.all([
        viewMode === 'archived'
          ? adminService.listArchivedStudents()
          : adminService.listStudents({
              class_id: classId || undefined,
              section_id: sectionId || undefined,
              search: search || undefined,
            }),
        adminService.listClasses(),
      ]);
      let rows = sRes.students || [];
      if (viewMode === 'active') {
        rows = rows.filter((r) => r.is_active);
      } else if (search.trim()) {
        const q = search.toLowerCase();
        rows = rows.filter(
          (st) =>
            (st.full_name || '').toLowerCase().includes(q) ||
            (st.roll_number || '').toLowerCase().includes(q) ||
            (st.admission_number || '').toLowerCase().includes(q)
        );
      }
      setStudents(rows);
      setClasses(cRes.classes || []);
    } finally {
      setLoading(false);
    }
  }, [viewMode, classId, sectionId, search]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeAdmin({ onStudentChange: () => void load() });

  const confirmArchive = async () => {
    if (!deletingStudent) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res: any = await adminService.deleteStudent(deletingStudent.id, false);
      setFeedback({ type: 'ok', text: res?.message || `${deletingStudent.full_name} archived.` });
      setDeletingStudent(null);
      void load();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to archive student.' });
    } finally {
      setBusy(false);
    }
  };

  const confirmRestore = async () => {
    if (!restoringStudent) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await adminService.restoreStudent(restoringStudent.id);
      setFeedback({ type: 'ok', text: res?.message || `${restoringStudent.full_name} restored to active status.` });
      setRestoringStudent(null);
      void load();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to restore student.' });
    } finally {
      setBusy(false);
    }
  };

  const selectedClass = classes.find((c) => c.id === classId);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Student Directory</h1>
          <p className="text-sm text-slate-500">Manage active college students and review or restore archived student records.</p>
        </div>
        <div className="flex gap-2 bg-slate-100 p-1 rounded-xl w-fit">
          <button
            onClick={() => setViewMode('active')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
              viewMode === 'active' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="h-3.5 w-3.5" /> Active Students
          </button>
          <button
            onClick={() => setViewMode('archived')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
              viewMode === 'archived' ? 'bg-white text-amber-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Archive className="h-3.5 w-3.5" /> Archived Students
          </button>
        </div>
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

      <Card className="p-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="sm:col-span-2 relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by name, roll number, admission number..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
        </div>
        <Select value={classId} onChange={(e) => { setClassId(e.target.value); setSectionId(''); }} disabled={viewMode === 'archived'}>
          <option value="">All Courses / Semesters</option>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Select value={sectionId} onChange={(e) => setSectionId(e.target.value)} disabled={!classId || viewMode === 'archived'}>
          <option value="">All Sections</option>
          {(selectedClass?.sections || []).map((s) => <option key={s.id} value={s.id}>Section {s.name}</option>)}
        </Select>
      </Card>

      <Card className="overflow-hidden">
        {loading ? (
          <LoadingScreen />
        ) : students.length === 0 ? (
          <EmptyState
            icon={viewMode === 'archived' ? <Archive className="h-6 w-6" /> : <Users className="h-6 w-6" />}
            title={viewMode === 'archived' ? 'No archived students' : 'No active students found'}
            description={
              viewMode === 'archived'
                ? 'Students archived to protect historical attendance will appear here and can be restored anytime.'
                : 'Students registered by faculty will appear here automatically.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-5 py-3">Roll / Admission</th>
                  <th className="px-5 py-3">Course / Section</th>
                  <th className="px-5 py-3">Guardian Contact</th>
                  <th className="px-5 py-3">Face Profile</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.map((st) => (
                  <tr key={st.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 flex items-center gap-3">
                      {st.photo_url ? (
                        <img src={st.photo_url} alt={st.full_name} className="h-9 w-9 rounded-full object-cover border border-slate-200" />
                      ) : (
                        <div className="h-9 w-9 rounded-full bg-indigo-50 text-indigo-700 font-bold text-xs flex items-center justify-center">
                          {st.full_name.charAt(0)}
                        </div>
                      )}
                      <span className="font-semibold text-slate-900">{st.full_name}</span>
                    </td>
                    <td className="px-5 py-3 font-mono text-xs">
                      <p>Roll: {st.roll_number}</p>
                      <p className="text-slate-500">Adm: {st.admission_number}</p>
                    </td>
                    <td className="px-5 py-3">{st.classes?.name} — {st.sections?.name}</td>
                    <td className="px-5 py-3 text-xs">
                      <p className="font-medium text-slate-800">{st.parent_name}</p>
                      <p className="text-slate-500">{st.parent_mobile}</p>
                    </td>
                    <td className="px-5 py-3">
                      {st.face_registered ? (
                        <Badge tone="emerald"><ScanFace className="h-3 w-3 mr-1" /> Registered</Badge>
                      ) : (
                        <Badge tone="amber">Pending</Badge>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <Badge tone={st.is_active ? 'emerald' : 'amber'}>{st.is_active ? 'Active' : 'Archived'}</Badge>
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap space-x-1">
                      {st.is_active ? (
                        <Button variant="ghost" size="sm" title="Archive student" onClick={() => setDeletingStudent(st)}>
                          <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                        </Button>
                      ) : (
                        <Button variant="secondary" size="sm" onClick={() => setRestoringStudent(st)}>
                          <RotateCcw className="h-3.5 w-3.5 text-emerald-600" /> Restore
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <ConfirmModal
        open={!!deletingStudent}
        onClose={() => setDeletingStudent(null)}
        onConfirm={() => void confirmArchive()}
        title="Archive Student"
        message={`Are you sure you want to archive ${deletingStudent?.full_name} (Roll: ${deletingStudent?.roll_number})?`}
        warning="All historical attendance records, reports, audit logs, and biometric data are preserved. You can restore this student from the Archived Students tab."
        confirmLabel="Archive Student"
        loading={busy}
      />

      <ConfirmModal
        open={!!restoringStudent}
        onClose={() => setRestoringStudent(null)}
        onConfirm={() => void confirmRestore()}
        title="Restore Archived Student"
        message={`Restore ${restoringStudent?.full_name} (Roll: ${restoringStudent?.roll_number}) back to the active student roster?`}
        warning="The student will regain login access and appear in new attendance sessions with existing history and biometrics intact."
        confirmLabel="Restore Student"
        confirmVariant="primary"
        loading={busy}
      />
    </div>
  );
};
