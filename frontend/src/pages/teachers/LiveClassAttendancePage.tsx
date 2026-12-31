import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Play,
  Send,
  Square,
  UserCheck,
  UserX,
  Video,
} from 'lucide-react';
import { useCamera } from '../../hooks/useCamera';
import { teacherService } from '../../services/teacherService';
import type {
  AttendanceSession,
  AttendanceStage,
  AttendanceStatus,
  TeacherAssignment,
} from '../../types';
import { Badge, Button, Card, ConfirmModal, Select, StatusBadge } from '../../components/ui';
import { formatDateTime } from '../../utils/cn';

interface LiveStudent {
  student_id: string;
  full_name: string;
  roll_number: string;
  admission_number: string;
  face_registered: boolean;
  status: AttendanceStatus;
  recognition_state: 'recognized' | 'uncertain' | 'pending';
  confidence: number;
  votes: number;
  track_id: number | null;
  last_detected_at: string | null;
  verification_method: 'face_auto' | 'face_confirmed' | 'manual';
}

interface DetectedTrack {
  track_id: number;
  bbox: [number, number, number, number];
  label: string;
  state: 'recognized' | 'uncertain' | 'unknown';
  confidence: number;
  votes: number;
}

export const LiveClassAttendancePage: React.FC = () => {
  const { videoRef, active: camActive, error: camError, startCamera, stopCamera, captureFrame } = useCamera();
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const loopTimerRef = useRef<number | null>(null);
  const processingRef = useRef(false);

  const [assignments, setAssignments] = useState<TeacherAssignment[]>([]);
  const [stages, setStages] = useState<AttendanceStage[]>([]);
  const [selectedPair, setSelectedPair] = useState('');
  const [selectedStageId, setSelectedStageId] = useState('');
  const [session, setSession] = useState<AttendanceSession | null>(null);
  const [students, setStudents] = useState<LiveStudent[]>([]);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [framesProcessed, setFramesProcessed] = useState(0);
  const [lastFrameFaces, setLastFrameFaces] = useState(0);
  const [engineInfo, setEngineInfo] = useState<{ detector: string; embedder: string; is_fallback: boolean; tracker: string } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [confirmSave, setConfirmSave] = useState(false);

  useEffect(() => {
    void teacherService.dashboard().then((res) => {
      setAssignments(res.assignments || []);
      setStages(res.stages || []);
      if (res.assignments?.length) {
        setSelectedPair(`${res.assignments[0].class_id}::${res.assignments[0].section_id}`);
      }
      if (res.stages?.length) setSelectedStageId(res.stages[0].id);
    });
    return () => {
      if (loopTimerRef.current) window.clearInterval(loopTimerRef.current);
    };
  }, []);

  const drawOverlay = useCallback((tracks: DetectedTrack[], frameSize?: [number, number]) => {
    const canvas = overlayRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;
    const cw = video.clientWidth || 640;
    const ch = video.clientHeight || 360;
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, cw, ch);

    const fw = frameSize?.[0] || video.videoWidth || cw;
    const fh = frameSize?.[1] || video.videoHeight || ch;
    const sx = cw / fw;
    const sy = ch / fh;

    tracks.forEach((t) => {
      const [x, y, w, h] = t.bbox;
      const color =
        t.state === 'recognized' ? '#10b981' : t.state === 'uncertain' ? '#f59e0b' : '#ef4444';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(x * sx, y * sy, w * sx, h * sy);
      const caption = `${t.label} #${t.track_id} ${t.confidence > 0 ? Math.round(t.confidence * 100) + '%' : ''}`;
      ctx.font = 'bold 12px Inter, sans-serif';
      const tw = ctx.measureText(caption).width + 10;
      ctx.fillStyle = color;
      ctx.fillRect(x * sx, Math.max(0, y * sy - 20), tw, 20);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(caption, x * sx + 5, Math.max(14, y * sy - 6));
    });
  }, [videoRef]);

  const stopLoop = useCallback(() => {
    if (loopTimerRef.current) {
      window.clearInterval(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    setScanning(false);
  }, []);

  const handleStartClassAttendance = async () => {
    if (!selectedPair || !selectedStageId) return;
    const [class_id, section_id] = selectedPair.split('::');
    setBusy(true);
    setFeedback(null);
    try {
      if (!camActive) {
        await startCamera();
      }
      const started = await teacherService.startAttendance({ class_id, section_id, stage_id: selectedStageId });
      setSession(started.session);
      const clsSnap = await teacherService.classroomStart({
        session_id: started.session.id,
        class_id,
        section_id,
        min_confirm_frames: 2,
      });
      setStudents(clsSnap.students || []);
      setEngineInfo(clsSnap.engine || null);
      setFramesProcessed(0);
      setScanning(true);
      setFeedback({ type: 'ok', text: 'Live classroom multi-face scanning started. Recognized students update automatically.' });

      const activeSessionId = started.session.id;
      if (loopTimerRef.current) window.clearInterval(loopTimerRef.current);
      loopTimerRef.current = window.setInterval(async () => {
        if (processingRef.current) return;
        const frame = captureFrame(0.82);
        if (!frame) return;
        processingRef.current = true;
        try {
          const snap = await teacherService.classroomProcessFrame({
            session_id: activeSessionId,
            image_base64: frame,
          });
          setFramesProcessed(snap.frames_processed || 0);
          setLastFrameFaces(snap.last_frame_faces || 0);
          if (Array.isArray(snap.students)) {
            setStudents((prev) =>
              snap.students.map((srv: LiveStudent) => {
                const local = prev.find((p) => p.student_id === srv.student_id);
                // Preserve explicit manual edits made by the teacher during the live scan
                if (local && local.verification_method === 'manual' && local.status !== 'pending') {
                  return local;
                }
                return srv;
              })
            );
          }
          drawOverlay(snap.detected_tracks || [], snap.frame_size);
        } catch (err: any) {
          setFeedback({ type: 'err', text: err?.message || 'Frame processing error.' });
        } finally {
          processingRef.current = false;
        }
      }, 1100);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to start class attendance.' });
    } finally {
      setBusy(false);
    }
  };

  const handleStopAttendance = async () => {
    stopLoop();
    if (!session) return;
    setBusy(true);
    try {
      const snap = await teacherService.classroomStop(session.id);
      setFramesProcessed(snap.frames_processed || framesProcessed);
      drawOverlay([]);
      setFeedback({
        type: 'warn',
        text: 'Scanning stopped. Review uncertain/pending students below, then click CONFIRM AND SAVE ATTENDANCE.',
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Could not stop session cleanly.' });
    } finally {
      setBusy(false);
    }
  };

  const setManualStatus = (studentId: string, status: AttendanceStatus) => {
    setStudents((prev) =>
      prev.map((s) =>
        s.student_id === studentId
          ? {
              ...s,
              status,
              verification_method: 'manual',
              recognition_state: status === 'present' ? 'recognized' : 'pending',
            }
          : s
      )
    );
  };

  const confirmAndSave = async () => {
    if (!session) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await teacherService.submitAttendance({
        session_id: session.id,
        records: students.map((s) => ({
          student_id: s.student_id,
          status: s.status,
          verification_method: s.verification_method || 'manual',
          confidence_score: s.confidence > 0 ? s.confidence : null,
        })),
        mark_complete: true,
      });
      setSession(res.session);
      setConfirmSave(false);
      stopLoop();
      stopCamera();
      setFeedback({ type: 'ok', text: 'Attendance confirmed and saved permanently. Admin Dashboard updated in real time!' });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to save attendance.' });
    } finally {
      setBusy(false);
    }
  };

  const total = students.length;
  const recognized = students.filter((s) => s.status === 'present').length;
  const uncertain = students.filter((s) => s.recognition_state === 'uncertain' && s.status === 'pending').length;
  const pending = students.filter((s) => s.status === 'pending').length;
  const progressPct = total > 0 ? Math.round(((total - pending) / total) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Live Class Attendance</h1>
          <p className="text-sm text-slate-500">
            Whole-class multi-face recognition with ByteTrack-style tracking and multi-frame confirmation.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={camActive ? 'emerald' : 'rose'}>
            <Video className="h-3 w-3 mr-1" /> {camActive ? 'Camera Connected' : 'Camera Off'}
          </Badge>
          {engineInfo && (
            <Badge tone={engineInfo.is_fallback ? 'amber' : 'indigo'}>
              {engineInfo.detector} + {engineInfo.embedder}
            </Badge>
          )}
        </div>
      </div>

      {/* Controls */}
      <Card className="p-4 flex flex-col lg:flex-row lg:items-end gap-3">
        <div className="flex-1">
          <Select label="Course / Semester & Section" value={selectedPair} onChange={(e) => setSelectedPair(e.target.value)} disabled={scanning}>
            {assignments.map((a) => (
              <option key={`${a.class_id}::${a.section_id}`} value={`${a.class_id}::${a.section_id}`}>
                {a.classes?.name} — Section {a.sections?.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex-1">
          <Select label="Lecture / Session Slot" value={selectedStageId} onChange={(e) => setSelectedStageId(e.target.value)} disabled={scanning}>
            {stages.map((st) => (
              <option key={st.id} value={st.id}>
                Session {st.stage_number}: {st.name} ({st.start_time.slice(0, 5)}–{st.end_time.slice(0, 5)})
              </option>
            ))}
          </Select>
        </div>
        <div className="flex gap-2">
          {!camActive && !scanning && (
            <Button variant="secondary" onClick={() => void startCamera()}>
              <Camera className="h-4 w-4" /> Connect Camera
            </Button>
          )}
          {!scanning ? (
            <Button onClick={() => void handleStartClassAttendance()} loading={busy} className="bg-teal-600 hover:bg-teal-700">
              <Play className="h-4 w-4" /> START CLASS ATTENDANCE
            </Button>
          ) : (
            <Button variant="danger" onClick={() => void handleStopAttendance()} loading={busy}>
              <Square className="h-4 w-4" /> STOP ATTENDANCE
            </Button>
          )}
        </div>
      </Card>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg text-sm border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.type === 'warn'
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {camError && (
        <div className="flex items-center gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-3">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {camError}
        </div>
      )}

      {/* Live Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <Card className="p-3 text-center"><p className="text-[11px] text-slate-500">Total Students</p><p className="text-xl font-bold">{total}</p></Card>
        <Card className="p-3 text-center border-emerald-200 bg-emerald-50/40"><p className="text-[11px] text-emerald-700">Recognized / Present</p><p className="text-xl font-bold text-emerald-700">{recognized}</p></Card>
        <Card className="p-3 text-center border-amber-200 bg-amber-50/40"><p className="text-[11px] text-amber-700">Needs Review</p><p className="text-xl font-bold text-amber-700">{uncertain}</p></Card>
        <Card className="p-3 text-center"><p className="text-[11px] text-slate-500">Pending</p><p className="text-xl font-bold text-slate-700">{pending}</p></Card>
        <Card className="p-3 text-center"><p className="text-[11px] text-teal-700">Progress</p><p className="text-xl font-bold text-teal-700">{progressPct}%</p></Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Live Camera + Tracking Overlay */}
        <Card className="lg:col-span-3 p-4 space-y-3">
          <div className="relative rounded-xl bg-slate-900 overflow-hidden aspect-video flex items-center justify-center">
            <video ref={videoRef} playsInline muted className={`w-full h-full object-cover ${camActive ? '' : 'hidden'}`} />
            <canvas ref={overlayRef} className="absolute inset-0 w-full h-full pointer-events-none" />
            {!camActive && (
              <div className="text-center text-slate-400 p-6">
                <Camera className="h-10 w-10 mx-auto mb-2 opacity-60" />
                <p className="text-sm font-medium">Classroom camera disconnected</p>
                <p className="text-xs mt-1">Click Connect Camera or START CLASS ATTENDANCE</p>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>Frames processed: <strong className="text-slate-800">{framesProcessed}</strong> • Faces in frame: <strong className="text-slate-800">{lastFrameFaces}</strong></span>
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Recognized</span>
              <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Uncertain</span>
              <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Unknown</span>
            </div>
          </div>
        </Card>

        {/* Live Student Recognition List */}
        <Card className="lg:col-span-2 flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Live Recognition Roster</h3>
            {session && <StatusBadge status={session.status} />}
          </div>
          <div className="overflow-y-auto max-h-[380px] divide-y divide-slate-100 flex-1">
            {students.length === 0 ? (
              <p className="p-6 text-xs text-center text-slate-400">
                Start class attendance to load the section roster and begin multi-face recognition.
              </p>
            ) : (
              students.map((s) => (
                <div
                  key={s.student_id}
                  className={`px-4 py-2.5 flex items-center justify-between gap-2 text-xs ${
                    s.status === 'present'
                      ? 'bg-emerald-50/40'
                      : s.recognition_state === 'uncertain'
                      ? 'bg-amber-50/50'
                      : ''
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">
                      #{s.roll_number} {s.full_name}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {s.confidence > 0 ? `${Math.round(s.confidence * 100)}% conf` : 'Not detected yet'}
                      {s.last_detected_at ? ` • ${formatDateTime(s.last_detected_at)}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button size="sm" variant={s.status === 'present' ? 'success' : 'secondary'} onClick={() => setManualStatus(s.student_id, 'present')}>
                      <UserCheck className="h-3 w-3" />
                    </Button>
                    <Button size="sm" variant={s.status === 'absent' ? 'danger' : 'secondary'} onClick={() => setManualStatus(s.student_id, 'absent')}>
                      <UserX className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
          {session && (
            <div className="p-3 border-t border-slate-100 bg-slate-50">
              <Button
                className="w-full bg-emerald-600 hover:bg-emerald-700"
                disabled={scanning || session.status === 'completed'}
                loading={busy}
                onClick={() => setConfirmSave(true)}
              >
                <Send className="h-4 w-4" /> CONFIRM AND SAVE ATTENDANCE
              </Button>
            </div>
          )}
        </Card>
      </div>

      <ConfirmModal
        open={confirmSave}
        onClose={() => setConfirmSave(false)}
        onConfirm={() => void confirmAndSave()}
        title="Confirm & Save Class Attendance"
        message={`Save attendance for ${total} students (${recognized} present, ${pending} pending)?`}
        warning={pending > 0 ? `${pending} student(s) are still pending and will NOT be automatically marked absent.` : 'This finalizes the session and notifies the Admin Dashboard.'}
        confirmLabel="Confirm & Save"
        confirmVariant="primary"
        loading={busy}
      />
    </div>
  );
};
