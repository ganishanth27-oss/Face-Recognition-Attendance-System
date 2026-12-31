import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, KeyRound, Plus, Search, Shield, Trash2, UserCheck, UserX } from 'lucide-react';
import { adminService } from '../../services/adminService';
import { useRealtimeAdmin } from '../../hooks/useRealtimeAdmin';
import type { ClassItem, Teacher } from '../../types';
import { Badge, Button, Card, ConfirmModal, EmptyState, Input, LoadingScreen, Modal } from '../../components/ui';

const emptyForm = {
  full_name: '',
  employee_id: '',
  email: '',
  mobile: '',
  login_id: '',
  password: '',
  department: '',
};

export const TeacherManagement: React.FC = () => {
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState<Teacher | null>(null);
  const [assignTeacher, setAssignTeacher] = useState<Teacher | null>(null);
  const [resetTeacher, setResetTeacher] = useState<Teacher | null>(null);
  const [deletingTeacher, setDeletingTeacher] = useState<Teacher | null>(null);
  const [hardDelete, setHardDelete] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [selectedPairs, setSelectedPairs] = useState<string[]>([]);
  const [form, setForm] = useState(emptyForm);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, cRes] = await Promise.all([
        adminService.listTeachers(search || undefined),
        adminService.listClasses(),
      ]);
      setTeachers(tRes.teachers || []);
      setClasses(cRes.classes || []);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to load faculty list.' });
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeAdmin({ onTeacherChange: () => void load() });

  const openCreate = () => {
    setEditingTeacher(null);
    setForm(emptyForm);
    setShowCreate(true);
  };

  const openEdit = (t: Teacher) => {
    setEditingTeacher(t);
    setForm({
      full_name: t.full_name,
      employee_id: t.employee_id,
      email: t.email,
      mobile: t.mobile || '',
      login_id: t.login_id,
      password: '',
      department: t.department || '',
    });
    setShowCreate(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      if (editingTeacher) {
        await adminService.updateTeacher(editingTeacher.id, {
          full_name: form.full_name.trim(),
          employee_id: form.employee_id.trim(),
          email: form.email.trim(),
          mobile: form.mobile.trim() || undefined,
          department: form.department.trim() || undefined,
        });
        setFeedback({ type: 'ok', text: `Updated faculty account '${form.full_name}'.` });
      } else {
        // Send undefined (omitted) for blank optional fields so Pydantic min_length never triggers HTTP 422!
        const payload: Record<string, unknown> = {
          full_name: form.full_name.trim(),
          employee_id: form.employee_id.trim(),
          email: form.email.trim(),
          password: form.password,
        };
        if (form.mobile.trim()) payload.mobile = form.mobile.trim();
        if (form.login_id.trim()) payload.login_id = form.login_id.trim();
        if (form.department.trim()) payload.department = form.department.trim();

        const res: any = await adminService.createTeacher(payload);
        setFeedback({
          type: 'ok',
          text: `Faculty '${form.full_name}' created successfully (Login ID: ${res.login_id}).`,
        });
      }
      setShowCreate(false);
      setForm(emptyForm);
      void load();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to save faculty account.' });
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (t: Teacher) => {
    setFeedback(null);
    try {
      await adminService.updateTeacher(t.id, { is_active: !t.is_active });
      setFeedback({ type: 'ok', text: `${t.full_name} is now ${!t.is_active ? 'active' : 'deactivated'}.` });
      void load();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Status update failed.' });
    }
  };

  const confirmDelete = async () => {
    if (!deletingTeacher) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res: any = await adminService.deactivateTeacher(deletingTeacher.id, hardDelete);
      setFeedback({ type: 'ok', text: res?.message || `${deletingTeacher.full_name} updated.` });
      setDeletingTeacher(null);
      setHardDelete(false);
      void load();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Action failed.' });
    } finally {
      setBusy(false);
    }
  };

  const openAssignModal = (t: Teacher) => {
    setAssignTeacher(t);
    setSelectedPairs((t.assignments || []).map((a) => `${a.class_id}::${a.section_id}`));
  };

  const saveAssignments = async () => {
    if (!assignTeacher) return;
    setBusy(true);
    try {
      const assignments = selectedPairs.map((pair) => {
        const [class_id, section_id] = pair.split('::');
        return { class_id, section_id, is_class_teacher: false };
      });
      await adminService.assignTeacherClasses(assignTeacher.id, assignments);
      setFeedback({ type: 'ok', text: `Updated course & section assignments for ${assignTeacher.full_name}.` });
      setAssignTeacher(null);
      void load();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to assign courses/sections.' });
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTeacher) return;
    setBusy(true);
    try {
      await adminService.resetTeacherPassword(resetTeacher.id, newPassword);
      setFeedback({ type: 'ok', text: `Password reset for ${resetTeacher.full_name}.` });
      setResetTeacher(null);
      setNewPassword('');
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Password reset failed.' });
    } finally {
      setBusy(false);
    }
  };

  const togglePair = (key: string) => {
    setSelectedPairs((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Faculty Management</h1>
          <p className="text-sm text-slate-500">Create faculty accounts, assign courses/semesters & sections, and manage credentials.</p>
        </div>
        <Button onClick={openCreate} className="bg-indigo-600 hover:bg-indigo-700">
          <Plus className="h-4 w-4" /> Add Faculty
        </Button>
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

      <Card className="p-4">
        <div className="relative max-w-sm">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by name, employee ID, department..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
        </div>
      </Card>

      <Card className="overflow-hidden">
        {loading ? (
          <LoadingScreen />
        ) : teachers.length === 0 ? (
          <EmptyState
            icon={<UserCheck className="h-6 w-6" />}
            title="No faculty members found"
            description="Add your first faculty account to assign courses, semesters, and sections."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3">Faculty Member</th>
                  <th className="px-5 py-3">Employee / Login ID</th>
                  <th className="px-5 py-3">Department</th>
                  <th className="px-5 py-3">Assigned Sections</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {teachers.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900">{t.full_name}</p>
                      <p className="text-xs text-slate-500">{t.email}</p>
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-mono text-xs text-slate-700">{t.employee_id}</p>
                      <p className="font-mono text-xs text-indigo-600">Login: {t.login_id}</p>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{t.department || '—'}</td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap gap-1.5">
                        {t.assignments?.length ? (
                          t.assignments.map((a, idx) => (
                            <Badge key={idx} tone="blue">
                              {a.classes?.name || 'Course'} - {a.sections?.name || 'Sec'}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-xs text-slate-400">Unassigned</span>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge tone={t.is_active ? 'emerald' : 'rose'}>
                        {t.is_active ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-1">
                      <Button variant="secondary" size="sm" onClick={() => openAssignModal(t)}>
                        <Shield className="h-3.5 w-3.5" /> Assign
                      </Button>
                      <Button variant="ghost" size="sm" title="Edit faculty" onClick={() => openEdit(t)}>
                        <Edit2 className="h-3.5 w-3.5 text-slate-600" />
                      </Button>
                      <Button variant="ghost" size="sm" title="Reset password" onClick={() => setResetTeacher(t)}>
                        <KeyRound className="h-3.5 w-3.5 text-indigo-600" />
                      </Button>
                      <Button variant="ghost" size="sm" title={t.is_active ? 'Deactivate' : 'Reactivate'} onClick={() => void toggleActive(t)}>
                        {t.is_active ? <UserX className="h-3.5 w-3.5 text-amber-600" /> : <UserCheck className="h-3.5 w-3.5 text-emerald-600" />}
                      </Button>
                      <Button variant="ghost" size="sm" title="Delete faculty" onClick={() => { setDeletingTeacher(t); setHardDelete(false); }}>
                        <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Add / Edit Faculty Modal */}
      <Modal open={showCreate} onClose={() => setShowCreate(false)} title={editingTeacher ? `Edit Faculty — ${editingTeacher.full_name}` : 'Add New Faculty'}>
        <form onSubmit={handleSave} className="space-y-4">
          <Input label="Full Name" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Employee ID" required placeholder="FAC001" value={form.employee_id} onChange={(e) => setForm({ ...form, employee_id: e.target.value })} />
            {!editingTeacher && (
              <Input label="Login ID (optional, min 3 chars)" placeholder="Defaults to Employee ID" value={form.login_id} onChange={(e) => setForm({ ...form, login_id: e.target.value })} />
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <Input label="Mobile Number (optional)" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {!editingTeacher && (
              <Input label="Initial Password (min 6 chars)" type="password" required minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            )}
            <Input label="Department (optional)" placeholder="e.g., CSE" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button type="submit" loading={busy} className="bg-indigo-600 hover:bg-indigo-700">
              {editingTeacher ? 'Save Changes' : 'Create Faculty'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Assign Courses / Semesters / Sections Modal */}
      <Modal open={!!assignTeacher} onClose={() => setAssignTeacher(null)} title={`Assign Courses & Sections — ${assignTeacher?.full_name}`} maxWidth="max-w-2xl">
        <div className="space-y-4 max-h-96 overflow-y-auto pr-1">
          {classes.map((c) => (
            <div key={c.id} className="border border-slate-200 rounded-lg p-3">
              <p className="text-sm font-semibold text-slate-800 mb-2">{c.name}</p>
              <div className="flex flex-wrap gap-2">
                {(c.sections || []).map((s) => {
                  const key = `${c.id}::${s.id}`;
                  const checked = selectedPairs.includes(key);
                  return (
                    <button
                      type="button"
                      key={s.id}
                      onClick={() => togglePair(key)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                        checked ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Section {s.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2 pt-4 mt-4 border-t border-slate-100">
          <Button variant="secondary" onClick={() => setAssignTeacher(null)}>Cancel</Button>
          <Button loading={busy} onClick={saveAssignments} className="bg-indigo-600 hover:bg-indigo-700">Save Assignments</Button>
        </div>
      </Modal>

      {/* Reset Password Modal */}
      <Modal open={!!resetTeacher} onClose={() => setResetTeacher(null)} title={`Reset Password — ${resetTeacher?.full_name}`}>
        <form onSubmit={handleResetPassword} className="space-y-4">
          <Input label="New Password (min 6 characters)" type="password" minLength={6} required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setResetTeacher(null)}>Cancel</Button>
            <Button type="submit" loading={busy} className="bg-indigo-600 hover:bg-indigo-700">Update Password</Button>
          </div>
        </form>
      </Modal>

      {/* Delete / Deactivate Faculty Confirm Modal */}
      <ConfirmModal
        open={!!deletingTeacher}
        onClose={() => setDeletingTeacher(null)}
        onConfirm={() => void confirmDelete()}
        title="Delete / Deactivate Faculty Account"
        message={`Are you sure you want to deactivate ${deletingTeacher?.full_name} (${deletingTeacher?.email})? The faculty member will lose login access, while historical attendance and activity logs will be preserved.`}
        warning="Deactivation is recommended. Permanent deletion is only allowed when no attendance sessions exist."
        confirmLabel={hardDelete ? 'Delete Permanently' : 'Deactivate Faculty'}
        loading={busy}
      />
    </div>
  );
};
