import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ScanFace,
  Send,
  UserCheck,
  UserX,
} from 'lucide-react';
import { useCamera } from '../../hooks/useCamera';
import { teacherService } from '../../services/teacherService';
import type {
  AttendanceSession,
  AttendanceStage,
  AttendanceStatus,
  RecognitionResponse,
  RosterItem,
  TeacherAssignment,
} from '../../types';
import { Badge, Button, Card, Select, StatusBadge } from '../../components/ui';

export const TakeAttendancePage: React.FC = () => {
  const { videoRef, active, error: camError, startCamera, stopCamera, captureFrame } = useCamera();

  const [assignments, setAssignments] = useState<TeacherAssignment[]>([]);
  const [stages, setStages] = useState<AttendanceStage[]>([]);
  const [selectedPair, setSelectedPair] = useState('');
  const [selectedStageId, setSelectedStageId] = useState('');
  const [session, setSession] = useState<AttendanceSession | null>(null);
  const [roster, setRoster] = useState<RosterItem[]>([]);
  const [lastMatch, setLastMatch] = useState<RecognitionResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    void teacherService.dashboard().then((res) => {
      setAssignments(res.assignments || []);
      setStages(res.stages || []);
      if (res.assignments?.length) {
        setSelectedPair(`${res.assignments[0].class_id}::${res.assignments[0].section_id}`);
      }
      if (res.stages?.length) {
        setSelectedStageId(res.stages[0].id);
      }
    });
  }, []);

  const startSession = async () => {
    if (!selectedPair || !selectedStageId) return;
    const [class_id, section_id] = selectedPair.split('::');
    setBusy(true);
    setFeedback(null);
    try {
      const res = await teacherService.startAttendance({ class_id, section_id, stage_id: selectedStageId });
      setSession(res.session);
      setRoster(res.roster || []);
      setFeedback({ type: 'ok', text: `Attendance session ready with ${res.roster.length} students.` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to start attendance session.' });
    } finally {
      setBusy(false);
    }
  };

  const scanFace = async () => {
    if (!session) return;
    // Multi-frame capture (2 frames slightly spaced) for better accuracy
    const frames: string[] = [];
    const f1 = captureFrame(0.88);
    if (f1) frames.push(f1);
    await new Promise((r) => setTimeout(r, 250));
    const f2 = captureFrame(0.88);
    if (f2) frames.push(f2);
    if (frames.length === 0) return;

    setBusy(true);
    setFeedback(null);
    try {
      const res = await teacherService.recognizeFace({
        session_id: session.id,
        class_id: session.class_id,
        section_id: session.section_id,
        images_base64: frames,
        auto_mark: true,
      });
      setLastMatch(res);
      if (res.state === 'recognized' && res.matched_student) {
        setRoster((prev) =>
          prev.map((item) =>
            item.id === res.matched_student!.id && item.status === 'pending'
              ? { ...item, status: 'present', verification_method: 'face_auto', confidence_score: res.confidence }
              : item
          )
        );
        setFeedback({
          type: 'ok',
          text: res.duplicate_prevented
            ? `${res.matched_student.full_name} is already marked (${res.marked_status}).`
            : `Recognized: ${res.matched_student.full_name} (${Math.round(res.confidence * 100)}% confidence).`,
        });
      } else if (res.state === 'needs_verification' && res.matched_student) {
        setFeedback({
          type: 'err',
          text: `Uncertain match for ${res.matched_student.full_name} (${Math.round(res.confidence * 100)}%). Teacher confirmation required.`,
        });
      } else {
        setFeedback({ type: 'err', text: res.message || 'Face not recognized. Please retry or mark manually.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Recognition error.' });
    } finally {
      setBusy(false);
    }
  };

  const setStudentStatus = (studentId: string, status: AttendanceStatus, method: 'face_confirmed' | 'manual' = 'manual') => {
    setRoster((prev) =>
      prev.map((item) => (item.id === studentId ? { ...item, status, verification_method: method } : item))
    );
  };

  const stats = useMemo(() => {
    const total = roster.length;
    const recognized = roster.filter((r) => r.verification_method === 'face_auto' && r.status === 'present').length;
    const verified = roster.filter((r) => r.verification_method !== 'face_auto' && r.status !== 'pending').length;
    const pending = roster.filter((r) => r.status === 'pending').length;
    const completedPct = total > 0 ? Math.round(((total - pending) / total) * 100) : 0;
    return { total, recognized, verified, pending, completedPct };
  }, [roster]);

  const submitFinal = async () => {
    if (!session) return;
    setBusy(true);
    setFeedback(null);
    try {
      const updated = await teacherService.submitAttendance({
        session_id: session.id,
        records: roster.map((r) => ({
          student_id: r.id,
          status: r.status,
          verification_method: r.verification_method || 'manual',
          confidence_score: r.confidence_score ?? null,
        })),
        mark_complete: true,
      });
      setSession(updated.session);
      setConfirmOpen(false);
      stopCamera();
      setFeedback({ type: 'ok', text: 'Attendance stage submitted and synchronized to Admin Portal!' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to submit attendance.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Four-Stage Attendance</h1>
        <p className="text-sm text-slate-500">
          Unidentified students remain Pending for teacher review — never auto-marked absent.
        </p>
      </div>

      {/* Setup bar */}
      <Card className="p-4 flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1">
          <Select label="Class & Section" value={selectedPair} onChange={(e) => setSelectedPair(e.target.value)}>
            {assignments.map((a) => (
              <option key={`${a.class_id}::${a.section_id}`} value={`${a.class_id}::${a.section_id}`}>
                Class {a.classes?.name} — Section {a.sections?.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex-1">
          <Select label="Attendance Stage" value={selectedStageId} onChange={(e) => setSelectedStageId(e.target.value)}>
            {stages.map((st) => (
              <option key={st.id} value={st.id}>
                Stage {st.stage_number}: {st.name} ({st.start_time.slice(0, 5)}–{st.end_time.slice(0, 5)})
              </option>
            ))}
          </Select>
        </div>
        <Button onClick={() => void startSession()} loading={busy} className="bg-teal-600 hover:bg-teal-700">
          TAKE ATTENDANCE
        </Button>
      </Card>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg text-sm border ${
            feedback.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {session && (
        <>
          {/* Live counters */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <Card className="p-3 text-center"><p className="text-[11px] text-slate-500">Total</p><p className="text-xl font-bold">{stats.total}</p></Card>
            <Card className="p-3 text-center"><p className="text-[11px] text-emerald-600">Recognized</p><p className="text-xl font-bold text-emerald-700">{stats.recognized}</p></Card>
            <Card className="p-3 text-center"><p className="text-[11px] text-sky-600">Verified</p><p className="text-xl font-bold text-sky-700">{stats.verified}</p></Card>
            <Card className="p-3 text-center"><p className="text-[11px] text-amber-600">Pending</p><p className="text-xl font-bold text-amber-700">{stats.pending}</p></Card>
            <Card className="p-3 text-center"><p className="text-[11px] text-slate-500">Completion</p><p className="text-xl font-bold text-teal-700">{stats.completedPct}%</p></Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            {/* Live Camera Panel */}
            <Card className="lg:col-span-2 p-4 space-y-4">
              <div className="rounded-xl bg-slate-900 overflow-hidden aspect-video flex items-center justify-center relative">
                <video ref={videoRef} playsInline muted className={`w-full h-full object-cover ${active ? '' : 'hidden'}`} />
                {!active && (
                  <div className="text-center text-slate-400">
                    <Camera className="h-9 w-9 mx-auto mb-2 opacity-60" />
                    <p className="text-xs">Start camera to scan student faces</p>
                  </div>
                )}
              </div>

              {camError && (
                <div className="flex items-center gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2.5">
                  <AlertTriangle className="h-4 w-4 shrink-0" /> {camError}
                </div>
              )}

              <div className="flex gap-2">
                {!active ? (
                  <Button onClick={() => void startCamera()} className="flex-1 bg-teal-600 hover:bg-teal-700">
                    <Camera className="h-4 w-4" /> Start Camera
                  </Button>
                ) : (
                  <>
                    <Button onClick={() => void scanFace()} loading={busy} className="flex-1 bg-teal-600 hover:bg-teal-700">
                      <ScanFace className="h-4 w-4" /> Scan & Recognize
                    </Button>
                    <Button variant="secondary" onClick={stopCamera}>Stop</Button>
                  </>
                )}
              </div>

              {lastMatch && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-700">Latest Result</span>
                    <Badge
                      tone={
                        lastMatch.state === 'recognized'
                          ? 'emerald'
                          : lastMatch.state === 'needs_verification'
                          ? 'amber'
                          : 'rose'
                      }
                    >
                      {lastMatch.state.replace('_', ' ')}
                    </Badge>
                  </div>
                  {lastMatch.matched_student && (
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-900">{lastMatch.matched_student.full_name}</p>
                        <p className="text-slate-500">Confidence: {Math.round(lastMatch.confidence * 100)}%</p>
                      </div>
                      {lastMatch.state === 'needs_verification' && (
                        <Button
                          size="sm"
                          variant="success"
                          onClick={() => setStudentStatus(lastMatch.matched_student!.id, 'present', 'face_confirmed')}
                        >
                          Confirm Present
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </Card>

            {/* Student Roster */}
            <Card className="lg:col-span-3 overflow-hidden flex flex-col">
              <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">Class Roster & Verification</h3>
                <StatusBadge status={session.status} />
              </div>
              <div className="overflow-y-auto max-h-[420px] divide-y divide-slate-100">
                {roster.map((r) => (
                  <div key={r.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        <span className="font-mono text-xs text-slate-500 mr-2">#{r.roll_number}</span>
                        {r.full_name}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <StatusBadge status={r.status} />
                        {!r.face_registered && <Badge tone="amber">No Face Data</Badge>}
                        {r.confidence_score != null && (
                          <span className="text-[11px] text-slate-400">{Math.round(r.confidence_score * 100)}% match</span>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-1">
                      <Button size="sm" variant={r.status === 'present' ? 'success' : 'secondary'} onClick={() => setStudentStatus(r.id, 'present')}>
                        <UserCheck className="h-3.5 w-3.5" /> P
                      </Button>
                      <Button size="sm" variant={r.status === 'absent' ? 'danger' : 'secondary'} onClick={() => setStudentStatus(r.id, 'absent')}>
                        <UserX className="h-3.5 w-3.5" /> A
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setStudentStatus(r.id, 'late')}>L</Button>
                      <Button size="sm" variant="secondary" onClick={() => setStudentStatus(r.id, 'excused')}>E</Button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-3">
                <p className="text-xs text-slate-600">
                  {stats.pending > 0 ? `${stats.pending} student(s) still pending review.` : 'All students reviewed!'}
                </p>
                {confirmOpen ? (
                  <div className="flex gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setConfirmOpen(false)}>Cancel</Button>
                    <Button size="sm" loading={busy} onClick={() => void submitFinal()} className="bg-emerald-600 hover:bg-emerald-700">
                      <CheckCircle2 className="h-4 w-4" /> Confirm Submit
                    </Button>
                  </div>
                ) : (
                  <Button size="sm" onClick={() => setConfirmOpen(true)} className="bg-teal-600 hover:bg-teal-700">
                    <Send className="h-4 w-4" /> Complete & Submit Stage
                  </Button>
                )}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
};
