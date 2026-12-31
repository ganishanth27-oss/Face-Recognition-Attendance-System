import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, Plus, Trash2, Users } from 'lucide-react';
import { adminService } from '../../services/adminService';
import type { ClassItem } from '../../types';
import { Badge, Button, Card, ConfirmModal, EmptyState, Input, LoadingScreen, Modal } from '../../components/ui';

export const ClassSectionManagement: React.FC = () => {
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showClassModal, setShowClassModal] = useState(false);
  const [sectionClass, setSectionClass] = useState<ClassItem | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ kind: 'course' | 'section'; id: string; label: string } | null>(null);

  const [className, setClassName] = useState('');
  const [displayOrder, setDisplayOrder] = useState(1);
  const [sectionName, setSectionName] = useState('');
  const [capacity, setCapacity] = useState(60);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminService.listClasses();
      setClasses(res.classes || []);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to load courses and sections.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await adminService.createClass({ name: className, display_order: Number(displayOrder) });
      setFeedback({ type: 'ok', text: `Course/Semester '${className}' created.` });
      setClassName('');
      setShowClassModal(false);
      void load();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to create course/semester.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sectionClass) return;
    setBusy(true);
    setFeedback(null);
    try {
      await adminService.createSection({ class_id: sectionClass.id, name: sectionName, capacity: Number(capacity) });
      setFeedback({ type: 'ok', text: `Section '${sectionName}' added to ${sectionClass.name}.` });
      setSectionName('');
      setSectionClass(null);
      void load();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to add section.' });
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setBusy(true);
    setFeedback(null);
    try {
      if (pendingDelete.kind === 'course') {
        await adminService.deleteClass(pendingDelete.id);
        setFeedback({ type: 'ok', text: `Course/Semester '${pendingDelete.label}' deleted.` });
      } else {
        await adminService.deleteSection(pendingDelete.id);
        setFeedback({ type: 'ok', text: `Section '${pendingDelete.label}' deleted.` });
      }
      setPendingDelete(null);
      void load();
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Could not delete item due to linked records.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Courses, Semesters & Sections</h1>
          <p className="text-sm text-slate-500">Manage college programs, semesters, sections, and enrolled student counts.</p>
        </div>
        <Button onClick={() => setShowClassModal(true)} className="bg-indigo-600 hover:bg-indigo-700">
          <Plus className="h-4 w-4" /> Add Course / Semester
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

      {loading ? (
        <LoadingScreen />
      ) : classes.length === 0 ? (
        <Card>
          <EmptyState
            icon={<BookOpen className="h-6 w-6" />}
            title="No courses or semesters configured"
            description="Create college courses/semesters (e.g., B.Tech CSE Sem 1) to get started."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {classes.map((c) => (
            <Card key={c.id} className="p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">{c.name}</h3>
                    <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                      <Users className="h-3.5 w-3.5" /> {c.student_count ?? 0} students enrolled
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button variant="secondary" size="sm" onClick={() => setSectionClass(c)}>
                      <Plus className="h-3.5 w-3.5" /> Section
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      title="Delete course/semester"
                      onClick={() => setPendingDelete({ kind: 'course', id: c.id, label: c.name })}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                    </Button>
                  </div>
                </div>

                <div className="mt-4 space-y-2">
                  {(c.sections || []).length === 0 ? (
                    <p className="text-xs text-slate-400">No sections added yet.</p>
                  ) : (
                    (c.sections || []).map((s) => (
                      <div key={s.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-100">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-slate-800">Section {s.name}</span>
                            <Badge tone="slate">{s.student_count ?? 0} students</Badge>
                          </div>
                          {s.teachers && s.teachers.length > 0 && (
                            <p className="text-[11px] text-indigo-600 mt-0.5">Faculty: {s.teachers.join(', ')}</p>
                          )}
                        </div>
                        <button
                          onClick={() => setPendingDelete({ kind: 'section', id: s.id, label: `${c.name}-${s.name}` })}
                          className="p-1 text-slate-400 hover:text-rose-600"
                          title="Delete section"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={showClassModal} onClose={() => setShowClassModal(false)} title="Create Course / Semester">
        <form onSubmit={handleCreateClass} className="space-y-4">
          <Input label="Course / Semester Name" placeholder="e.g., B.Tech CSE - Sem 3" required value={className} onChange={(e) => setClassName(e.target.value)} />
          <Input label="Display Order" type="number" required value={displayOrder} onChange={(e) => setDisplayOrder(Number(e.target.value))} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowClassModal(false)}>Cancel</Button>
            <Button type="submit" loading={busy} className="bg-indigo-600 hover:bg-indigo-700">Create</Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!sectionClass} onClose={() => setSectionClass(null)} title={`Add Section to ${sectionClass?.name}`}>
        <form onSubmit={handleCreateSection} className="space-y-4">
          <Input label="Section Name" placeholder="A, B, C, D..." required value={sectionName} onChange={(e) => setSectionName(e.target.value)} />
          <Input label="Capacity" type="number" min={1} max={300} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setSectionClass(null)}>Cancel</Button>
            <Button type="submit" loading={busy} className="bg-indigo-600 hover:bg-indigo-700">Add Section</Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => void confirmDelete()}
        title={`Delete ${pendingDelete?.kind === 'course' ? 'Course / Semester' : 'Section'}`}
        message={`Are you sure you want to delete '${pendingDelete?.label}'?`}
        warning="Deletion is blocked automatically if students or attendance records are linked."
        confirmLabel="Delete"
        loading={busy}
      />
    </div>
  );
};
