import React, { useCallback, useEffect, useState } from 'react';
import { BookMarked, Building2, Plus, Trash2, AlertCircle } from 'lucide-react';
import { adminService } from '../../services/adminService';
import type { ClassItem } from '../../types';
import { Badge, Button, Card, ConfirmModal, EmptyState, Input, LoadingScreen, Modal, Select } from '../../components/ui';

export const DepartmentsSubjectsPage: React.FC = () => {
  const [departments, setDepartments] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [courses, setCourses] = useState<ClassItem[]>([]);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [showDeptModal, setShowDeptModal] = useState(false);
  const [showSubjModal, setShowSubjModal] = useState(false);
  const [deptForm, setDeptForm] = useState({ name: '', code: '', description: '' });
  const [subjForm, setSubjForm] = useState({ name: '', code: '', department_id: '', class_id: '', credits: 3 });

  const [pendingDelete, setPendingDelete] = useState<{ kind: 'department' | 'subject'; item: any } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [dRes, sRes, cRes] = await Promise.all([
        adminService.listDepartments(),
        adminService.listSubjects(),
        adminService.listClasses(),
      ]);
      setDepartments(dRes.departments || []);
      setSubjects(sRes.subjects || []);
      setCourses(cRes.classes || []);
      setMigrationRequired(Boolean(dRes.migration_required || sRes.migration_required));
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to load college departments and subjects.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await adminService.createDepartment({
        name: deptForm.name,
        code: deptForm.code,
        description: deptForm.description || undefined,
      });
      setFeedback({ type: 'ok', text: `Department '${deptForm.name}' created.` });
      setDeptForm({ name: '', code: '', description: '' });
      setShowDeptModal(false);
      void load();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Could not create department.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSubj = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await adminService.createSubject({
        name: subjForm.name,
        code: subjForm.code,
        department_id: subjForm.department_id || undefined,
        class_id: subjForm.class_id || undefined,
        credits: Number(subjForm.credits),
      });
      setFeedback({ type: 'ok', text: `Subject '${subjForm.name}' created.` });
      setSubjForm({ name: '', code: '', department_id: '', class_id: '', credits: 3 });
      setShowSubjModal(false);
      void load();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Could not create subject.' });
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setBusy(true);
    setFeedback(null);
    try {
      if (pendingDelete.kind === 'department') {
        await adminService.deleteDepartment(pendingDelete.item.id, false);
        setFeedback({ type: 'ok', text: `Department '${pendingDelete.item.name}' deactivated safely.` });
      } else {
        await adminService.deleteSubject(pendingDelete.item.id, false);
        setFeedback({ type: 'ok', text: `Subject '${pendingDelete.item.name}' deactivated safely.` });
      }
      setPendingDelete(null);
      void load();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Delete failed.' });
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingScreen label="Loading departments and subjects..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Departments & Subjects</h1>
          <p className="text-sm text-slate-500">Manage college departments, academic subjects, codes, and credits.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setShowDeptModal(true)}>
            <Plus className="h-4 w-4" /> Add Department
          </Button>
          <Button onClick={() => setShowSubjModal(true)} className="bg-indigo-600 hover:bg-indigo-700">
            <Plus className="h-4 w-4" /> Add Subject
          </Button>
        </div>
      </div>

      {migrationRequired && (
        <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm">
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <p className="font-semibold">Database Migration Required</p>
            <p className="text-xs mt-0.5">
              Run <code className="font-mono bg-amber-100 px-1 rounded">supabase/migrations/003_college_upgrade.sql</code> in your Supabase SQL Editor to activate Departments, Academic Years, and Subjects tables.
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg text-sm border ${
            feedback.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Departments */}
      <Card className="p-5">
        <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2 mb-4">
          <Building2 className="h-4 w-4 text-indigo-600" /> Departments
        </h2>
        {departments.length === 0 ? (
          <EmptyState
            icon={<Building2 className="h-6 w-6" />}
            title="No departments yet"
            description="Create college departments such as CSE, ECE, ME, CE, or MBA."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {departments.map((d) => (
              <div key={d.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 text-sm">{d.name}</span>
                    <Badge tone="indigo">{d.code}</Badge>
                  </div>
                  {d.description && <p className="text-xs text-slate-500 mt-1">{d.description}</p>}
                  <div className="mt-2">
                    <Badge tone={d.is_active ? 'emerald' : 'rose'}>{d.is_active ? 'Active' : 'Inactive'}</Badge>
                  </div>
                </div>
                {d.is_active && (
                  <button
                    onClick={() => setPendingDelete({ kind: 'department', item: d })}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                    title="Deactivate Department"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Subjects */}
      <Card className="overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
          <BookMarked className="h-4 w-4 text-indigo-600" />
          <h2 className="text-base font-semibold text-slate-900">Subjects</h2>
        </div>
        {subjects.length === 0 ? (
          <EmptyState
            icon={<BookMarked className="h-6 w-6" />}
            title="No subjects configured"
            description="Add subjects and link them to departments and courses/semesters."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3">Subject Code</th>
                  <th className="px-5 py-3">Subject Name</th>
                  <th className="px-5 py-3">Department</th>
                  <th className="px-5 py-3">Course / Semester</th>
                  <th className="px-5 py-3">Credits</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {subjects.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-indigo-700">{s.code}</td>
                    <td className="px-5 py-3 font-semibold text-slate-900">{s.name}</td>
                    <td className="px-5 py-3 text-xs">{s.departments?.code || '—'}</td>
                    <td className="px-5 py-3 text-xs">{s.classes?.name || '—'}</td>
                    <td className="px-5 py-3 text-xs">{s.credits}</td>
                    <td className="px-5 py-3"><Badge tone={s.is_active ? 'emerald' : 'rose'}>{s.is_active ? 'Active' : 'Inactive'}</Badge></td>
                    <td className="px-5 py-3 text-right">
                      {s.is_active && (
                        <Button variant="ghost" size="sm" onClick={() => setPendingDelete({ kind: 'subject', item: s })}>
                          <Trash2 className="h-3.5 w-3.5 text-rose-600" />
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

      <Modal open={showDeptModal} onClose={() => setShowDeptModal(false)} title="Add Department">
        <form onSubmit={handleCreateDept} className="space-y-4">
          <Input label="Department Name" placeholder="Computer Science & Engineering" required value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} />
          <Input label="Department Code" placeholder="CSE" required value={deptForm.code} onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })} />
          <Input label="Description (optional)" value={deptForm.description} onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowDeptModal(false)}>Cancel</Button>
            <Button type="submit" loading={busy} className="bg-indigo-600 hover:bg-indigo-700">Create Department</Button>
          </div>
        </form>
      </Modal>

      <Modal open={showSubjModal} onClose={() => setShowSubjModal(false)} title="Add Subject">
        <form onSubmit={handleCreateSubj} className="space-y-4">
          <Input label="Subject Name" placeholder="Data Structures & Algorithms" required value={subjForm.name} onChange={(e) => setSubjForm({ ...subjForm, name: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Subject Code" placeholder="CS301" required value={subjForm.code} onChange={(e) => setSubjForm({ ...subjForm, code: e.target.value })} />
            <Input label="Credits" type="number" min={1} max={10} value={subjForm.credits} onChange={(e) => setSubjForm({ ...subjForm, credits: Number(e.target.value) })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Select label="Department (optional)" value={subjForm.department_id} onChange={(e) => setSubjForm({ ...subjForm, department_id: e.target.value })}>
              <option value="">None</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.code} — {d.name}</option>)}
            </Select>
            <Select label="Course / Semester (optional)" value={subjForm.class_id} onChange={(e) => setSubjForm({ ...subjForm, class_id: e.target.value })}>
              <option value="">None</option>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowSubjModal(false)}>Cancel</Button>
            <Button type="submit" loading={busy} className="bg-indigo-600 hover:bg-indigo-700">Create Subject</Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => void confirmDelete()}
        title={`Deactivate ${pendingDelete?.kind === 'department' ? 'Department' : 'Subject'}`}
        message={`Are you sure you want to deactivate '${pendingDelete?.item?.name}'?`}
        warning="Historical records linked to this item will be safely retained."
        confirmLabel="Deactivate"
        loading={busy}
      />
    </div>
  );
};
