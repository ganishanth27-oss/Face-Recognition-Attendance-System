import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Edit2, Plus, ScanFace, Search, Trash2, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { teacherService } from '../../services/teacherService';
import type { Student, TeacherAssignment } from '../../types';
import { Badge, Button, Card, EmptyState, Input, LoadingScreen, Modal, Select } from '../../components/ui';

const emptyForm = {
  full_name: '',
  roll_number: '',
  admission_number: '',
  class_id: '',
  section_id: '',
  gender: '',
  date_of_birth: '',
  parent_name: '',
  parent_mobile: '',
  login_id: '',
  password: '',
};

export const TeacherStudents: React.FC = () => {
  const [students, setStudents] = useState<Student[]>([]);
  const [assignments, setAssignments] = useState<TeacherAssignment[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Student | null>(null);
  const [deleting, setDeleting] = useState<Student | null>(null);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [deleteBlockedReason, setDeleteBlockedReason] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string; studentId?: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, aRes] = await Promise.all([
        teacherService.listStudents({ search: search || undefined }),
        teacherService.listAssignments(),
      ]);
      setStudents(sRes.students || []);
      const assigns = aRes.assignments || [];
      setAssignments(assigns);
      if (assigns.length > 0) {
        setForm((prev) =>
          prev.class_id && prev.section_id
            ? prev
            : {
                ...prev,
                class_id: assigns[0].class_id,
                section_id: assigns[0].section_id,
              }
        );
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to load students or faculty assignments.' });
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    void load();
  }, [load]);

  const openAdd = () => {
    setFeedback(null);
    if (assignments.length === 0) {
      setFeedback({
        type: 'err',
        text: 'No course/semester and section is assigned to your faculty account yet. Ask your College Administrator to assign one in Admin Portal → Faculty → Assign.',
      });
      return;
    }
    setEditing(null);
    setForm({
      ...emptyForm,
      class_id: assignments[0].class_id,
      section_id: assignments[0].section_id,
    });
    setShowModal(true);
  };

  const openEdit = (s: Student) => {
    setFeedback(null);
    setEditing(s);
    setForm({
      full_name: s.full_name,
      roll_number: s.roll_number,
      admission_number: s.admission_number,
      class_id: s.class_id,
      section_id: s.section_id,
      gender: s.gender || '',
      date_of_birth: s.date_of_birth || '',
      parent_name: s.parent_name,
      parent_mobile: s.parent_mobile,
      login_id: '',
      password: '',
    });
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      if (editing) {
        const payload: Record<string, unknown> = {
          full_name: form.full_name.trim(),
          roll_number: form.roll_number.trim(),
          admission_number: form.admission_number.trim(),
          parent_name: form.parent_name.trim(),
          parent_mobile: form.parent_mobile.trim(),
        };
        if (form.gender) payload.gender = form.gender;
        if (form.date_of_birth) payload.date_of_birth = form.date_of_birth;
        await teacherService.updateStudent(editing.id, payload);
        setFeedback({ type: 'ok', text: `Updated student '${form.full_name.trim()}'.` });
      } else {
        // Omit blank optional fields so Pydantic never rejects empty strings with HTTP 422
        const payload: Record<string, unknown> = {
          full_name: form.full_name.trim(),
          roll_number: form.roll_number.trim(),
          admission_number: form.admission_number.trim(),
          class_id: form.class_id,
          section_id: form.section_id,
          parent_name: form.parent_name.trim(),
          parent_mobile: form.parent_mobile.trim(),
          login_id: form.login_id.trim(),
          password: form.password,
        };
        if (form.gender) payload.gender = form.gender;
        if (form.date_of_birth) payload.date_of_birth = form.date_of_birth;

        const res = await teacherService.addStudent(payload);
        setFeedback({
          type: 'ok',
          text: `Registered '${res.student.full_name}' (Login ID: ${res.login_id}).`,
          studentId: res.student.id,
        });
      }
      setShowModal(false);
      void load();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Could not save student.' });
    } finally {
      setSaving(false);
    }
  };

  const confirmPermanentDelete = async () => {
    if (!deleting || !confirmChecked || saving) return;
    setSaving(true);
    setFeedback(null);
    setDeleteBlockedReason(null);
    try {
      const res = await teacherService.deactivateStudent(deleting.id, true);
      setStudents((prev) => prev.filter((st) => st.id !== deleting.id));
      setFeedback({
        type: 'ok',
        text: res?.message || `Student '${deleting.full_name}' permanently deleted.`,
      });
      setDeleting(null);
      setConfirmChecked(false);
      void load();
    } catch (err: any) {
      if (err?.status === 409) {
        // Keep modal open and offer explicit Archive Student option
        setDeleteBlockedReason(
          err?.message ||
            'Historical attendance records exist for this student and are protected for academic and audit integrity.'
        );
      } else {
        setFeedback({
          type: 'err',
          text: err?.message || 'Permanent deletion failed.',
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const confirmArchiveStudent = async () => {
    if (!deleting || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await teacherService.deactivateStudent(deleting.id, false);
      setStudents((prev) => prev.filter((st) => st.id !== deleting.id));
      setFeedback({
        type: 'ok',
        text:
          res?.message ||
          `Student '${deleting.full_name}' archived. All attendance history, reports, and biometrics are preserved.`,
      });
      setDeleting(null);
      setConfirmChecked(false);
      setDeleteBlockedReason(null);
      void load();
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Failed to archive student.',
      });
    } finally {
      setSaving(false);
    }
  };

  const selectedPairValue = `${form.class_id}::${form.section_id}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Student Registration</h1>
          <p className="text-sm text-slate-500">Add and manage students in your assigned courses, semesters, and sections.</p>
        </div>
        <Button onClick={openAdd} className="bg-teal-600 hover:bg-teal-700">
          <Plus className="h-4 w-4" /> ADD STUDENT
        </Button>
      </div>

      {!loading && assignments.length === 0 && (
        <div className="flex items-start gap-2.5 px-4 py-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-sm">
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-amber-600" />
          <div>
            <p className="font-semibold">No Course / Section Assigned Yet</p>
            <p className="text-xs mt-0.5">
              Your faculty account currently has no assigned courses, semesters, or sections. Please ask your College Administrator to assign one in{' '}
              <strong>Admin Portal → Faculty → Assign</strong> before registering students.
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg text-sm border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
            feedback.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          <span>{feedback.text}</span>
          {feedback.studentId && (
            <Link
              to={`/teachers/face-registration?student=${feedback.studentId}`}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 bg-white px-3 py-1.5 rounded-lg border border-teal-200 hover:bg-teal-50 shrink-0"
            >
              <ScanFace className="h-3.5 w-3.5" /> Register Face Now
            </Link>
          )}
        </div>
      )}

      <Card className="p-4">
        <div className="relative max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by student name or roll/register number..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-200"
          />
        </div>
      </Card>

      <Card className="overflow-hidden">
        {loading ? (
          <LoadingScreen />
        ) : students.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" />}
            title="No students registered"
            description={
              assignments.length === 0
                ? 'Once your administrator assigns a course/section to you, click ADD STUDENT to register students.'
                : 'Click ADD STUDENT to register students for your assigned courses and sections.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-5 py-3">Roll / Admission</th>
                  <th className="px-5 py-3">Course / Sec</th>
                  <th className="px-5 py-3">Guardian</th>
                  <th className="px-5 py-3">Face Profile</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 flex items-center gap-3">
                      {s.photo_url ? (
                        <img src={s.photo_url} alt={s.full_name} className="h-9 w-9 rounded-full object-cover border" />
                      ) : (
                        <div className="h-9 w-9 rounded-full bg-teal-50 text-teal-700 font-bold text-xs flex items-center justify-center">
                          {s.full_name.charAt(0)}
                        </div>
                      )}
                      <div>
                        <p className="font-semibold text-slate-900">{s.full_name}</p>
                        {!s.is_active && <Badge tone="rose">Inactive</Badge>}
                      </div>
                    </td>
                    <td className="px-5 py-3 font-mono text-xs">
                      <p>Roll: {s.roll_number}</p>
                      <p className="text-slate-500">Adm: {s.admission_number}</p>
                    </td>
                    <td className="px-5 py-3 text-xs">{s.classes?.name} — {s.sections?.name}</td>
                    <td className="px-5 py-3 text-xs">
                      <p className="font-medium text-slate-800">{s.parent_name}</p>
                      <p className="text-slate-500">{s.parent_mobile}</p>
                    </td>
                    <td className="px-5 py-3">
                      <Link to={`/teachers/face-registration?student=${s.id}`}>
                        {s.face_registered ? (
                          <Badge tone="emerald"><ScanFace className="h-3 w-3 mr-1" /> Registered</Badge>
                        ) : (
                          <Badge tone="amber">Register Face</Badge>
                        )}
                      </Link>
                    </td>
                    <td className="px-5 py-3 text-right space-x-1">
                      <Button variant="ghost" size="sm" title="Edit student" onClick={() => openEdit(s)}>
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        title="Permanently delete student"
                        onClick={() => {
                          setDeleting(s);
                          setConfirmChecked(false);
                          setDeleteBlockedReason(null);
                        }}
                      >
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

      <Modal open={showModal} onClose={() => !saving && setShowModal(false)} title={editing ? `Edit ${editing.full_name}` : 'ADD STUDENT'} maxWidth="max-w-xl">
        <form onSubmit={handleSubmit} className="space-y-4">
          {!editing && (
            <Select
              label="Assigned Course / Semester & Section"
              value={selectedPairValue}
              onChange={(e) => {
                const [class_id, section_id] = e.target.value.split('::');
                setForm({ ...form, class_id, section_id });
              }}
              required
            >
              {assignments.map((a) => (
                <option key={`${a.class_id}::${a.section_id}`} value={`${a.class_id}::${a.section_id}`}>
                  {a.classes?.name} — Section {a.sections?.name}
                </option>
              ))}
            </Select>
          )}
          <Input label="Student Full Name" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Roll / Register Number" required value={form.roll_number} onChange={(e) => setForm({ ...form, roll_number: e.target.value })} />
            <Input label="Admission Number" required value={form.admission_number} onChange={(e) => setForm({ ...form, admission_number: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Select label="Gender (optional)" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
              <option value="">Prefer not to say</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
            </Select>
            <Input label="Date of Birth (optional)" type="date" value={form.date_of_birth} onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Parent / Guardian Name" required value={form.parent_name} onChange={(e) => setForm({ ...form, parent_name: e.target.value })} />
            <Input label="Guardian Mobile Number" required value={form.parent_mobile} onChange={(e) => setForm({ ...form, parent_mobile: e.target.value })} />
          </div>
          {!editing && (
            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
              <Input label="Student Login ID (min 3 chars)" required minLength={3} placeholder="STU1001" value={form.login_id} onChange={(e) => setForm({ ...form, login_id: e.target.value })} />
              <Input label="Student Password (min 6 chars)" type="password" required minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" disabled={saving} onClick={() => setShowModal(false)}>Cancel</Button>
            <Button type="submit" loading={saving} className="bg-teal-600 hover:bg-teal-700">
              {editing ? 'Save Changes' : 'Register Student'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!deleting}
        onClose={() => {
          if (!saving) {
            setDeleting(null);
            setConfirmChecked(false);
            setDeleteBlockedReason(null);
          }
        }}
        title={deleteBlockedReason ? 'Permanent Deletion Blocked' : 'Permanently Delete Student'}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm space-y-1">
            <p className="font-bold text-slate-900">{deleting?.full_name}</p>
            <p className="text-xs text-slate-600 font-mono">
              Roll / Register No: {deleting?.roll_number}
            </p>
            <p className="text-xs text-slate-600 font-mono">
              Admission No: {deleting?.admission_number}
            </p>
            {deleting && !deleting.is_active && (
              <div className="pt-1">
                <Badge tone="rose">Currently Inactive / Archived</Badge>
              </div>
            )}
          </div>

          {deleteBlockedReason ? (
            <>
              <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-3 text-xs text-amber-900 space-y-1.5">
                <p className="font-semibold">Why permanent deletion is unavailable:</p>
                <p>{deleteBlockedReason}</p>
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-3 text-xs text-slate-700 space-y-1">
                <p className="font-semibold text-slate-900">Recommended Alternative: Archive Student</p>
                <ul className="list-disc pl-4 space-y-0.5">
                  <li>Removes the student from the default active student list.</li>
                  <li>Excludes the student from new attendance sessions.</li>
                  <li>Preserves all attendance history, reports, audit logs, and biometric data.</li>
                  <li>Allows authorized Administrators to restore the student later.</li>
                </ul>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={saving}
                  onClick={() => {
                    setDeleting(null);
                    setConfirmChecked(false);
                    setDeleteBlockedReason(null);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  className="bg-amber-600 hover:bg-amber-700 text-white"
                  loading={saving}
                  onClick={() => void confirmArchiveStudent()}
                >
                  Archive Student
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800 space-y-1">
                <p className="font-semibold">Warning: This action cannot be undone.</p>
                <p>
                  This permanently removes the student profile, login credentials, encrypted face
                  embeddings, and stored face images. Students with historical attendance records are
                  automatically protected and cannot be deleted by faculty.
                </p>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={confirmChecked}
                  onChange={(e) => setConfirmChecked(e.target.checked)}
                  disabled={saving}
                  className="mt-0.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                />
                <span>
                  I confirm that I want to permanently delete <strong>{deleting?.full_name}</strong> and
                  understand this cannot be reversed.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={saving}
                  onClick={() => {
                    setDeleting(null);
                    setConfirmChecked(false);
                    setDeleteBlockedReason(null);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  disabled={!confirmChecked}
                  loading={saving}
                  onClick={() => void confirmPermanentDelete()}
                >
                  Permanently Delete
                </Button>
              </div>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
};
