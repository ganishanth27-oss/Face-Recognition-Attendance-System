import React, { useEffect, useState } from 'react';
import { Camera, CheckCircle2, RefreshCw, ScanFace, Trash2, UploadCloud, AlertTriangle } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useCamera } from '../../hooks/useCamera';
import { teacherService } from '../../services/teacherService';
import type { FaceQualityResult, Student } from '../../types';
import { Badge, Button, Card, Select } from '../../components/ui';

const ANGLE_PROMPTS = [
  { key: 'front', label: 'Front Facing', hint: 'Look directly at the camera with neutral expression.' },
  { key: 'left', label: 'Slight Left Angle', hint: 'Turn your head slightly to the left.' },
  { key: 'right', label: 'Slight Right Angle', hint: 'Turn your head slightly to the right.' },
  { key: 'expression', label: 'Natural Smile', hint: 'Look at the camera with a natural expression.' },
];

export const FaceRegistrationPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { videoRef, active, error: camError, startCamera, stopCamera, captureFrame } = useCamera();

  const [students, setStudents] = useState<Student[]>([]);
  const [selectedId, setSelectedId] = useState(searchParams.get('student') || '');
  const [angleIdx, setAngleIdx] = useState(0);
  const [samples, setSamples] = useState<{ image_base64: string; angle_label: string; quality: number }[]>([]);
  const [lastQuality, setLastQuality] = useState<FaceQualityResult | null>(null);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    void teacherService.listStudents().then((res) => {
      const list = res.students || [];
      setStudents(list);
      if (!selectedId && list.length > 0) setSelectedId(list[0].id);
    });
  }, []);

  const currentStudent = students.find((s) => s.id === selectedId);
  const currentAngle = ANGLE_PROMPTS[angleIdx];

  const handleCaptureAndValidate = async () => {
    const frame = captureFrame(0.9);
    if (!frame) return;
    setBusy(true);
    setFeedback(null);
    try {
      const quality = await teacherService.detectFace(frame);
      setLastQuality(quality);
      if (!quality.valid) {
        setFeedback({ type: 'err', text: quality.issues.join(' ') || 'Image quality check failed.' });
        return;
      }
      setSamples((prev) => [
        ...prev,
        { image_base64: frame, angle_label: currentAngle.key, quality: quality.quality_score },
      ]);
      setFeedback({ type: 'ok', text: `Captured '${currentAngle.label}' (Quality: ${Math.round(quality.quality_score * 100)}%).` });
      if (angleIdx < ANGLE_PROMPTS.length - 1) setAngleIdx((i) => i + 1);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Face detection error.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!selectedId || samples.length === 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await teacherService.registerFace({
        student_id: selectedId,
        samples: samples.map((s) => ({ image_base64: s.image_base64, angle_label: s.angle_label })),
        replace_existing: replaceExisting,
      });
      setFeedback({
        type: 'ok',
        text: `Saved ${res.registered_count} encrypted face embedding(s) using ${res.model_name} (avg quality ${Math.round(res.average_quality * 100)}%).`,
      });
      setSamples([]);
      setAngleIdx(0);
      const refreshed = await teacherService.listStudents();
      setStudents(refreshed.students || []);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to register face profile.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Student Face Registration</h1>
        <p className="text-sm text-slate-500">
          Capture multiple angles and lighting samples for accurate, encrypted facial embeddings.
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Camera Preview */}
        <Card className="lg:col-span-2 p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <Select label="Select Student" value={selectedId} onChange={(e) => { setSelectedId(e.target.value); setSamples([]); setAngleIdx(0); }}>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.roll_number} — {s.full_name} {s.face_registered ? '✓' : '(Pending)'}
                </option>
              ))}
            </Select>
            <label className="flex items-center gap-2 text-xs text-slate-700 pb-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
                className="rounded border-slate-300 text-teal-600"
              />
              Replace existing face embeddings
            </label>
          </div>

          <div className="rounded-xl bg-slate-900 overflow-hidden relative aspect-video flex items-center justify-center">
            <video ref={videoRef} playsInline muted className={`w-full h-full object-cover ${active ? '' : 'hidden'}`} />
            {!active && (
              <div className="text-center text-slate-400 p-6">
                <Camera className="h-10 w-10 mx-auto mb-2 opacity-60" />
                <p className="text-sm font-medium">Camera is off</p>
                <p className="text-xs mt-1">Click Start Camera to begin multi-angle capture</p>
              </div>
            )}
            {active && (
              <div className="absolute bottom-3 left-3 right-3 bg-slate-900/75 backdrop-blur-sm text-white rounded-lg px-4 py-2 text-xs flex items-center justify-between">
                <span><strong>Step {angleIdx + 1}/4: {currentAngle.label}</strong> — {currentAngle.hint}</span>
              </div>
            )}
          </div>

          {camError && (
            <div className="flex items-center gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-3">
              <AlertTriangle className="h-4 w-4 shrink-0" /> {camError}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {!active ? (
              <Button onClick={() => void startCamera()} className="bg-teal-600 hover:bg-teal-700">
                <Camera className="h-4 w-4" /> Start Camera
              </Button>
            ) : (
              <>
                <Button onClick={() => void handleCaptureAndValidate()} loading={busy} className="bg-teal-600 hover:bg-teal-700">
                  <ScanFace className="h-4 w-4" /> Capture {currentAngle.label}
                </Button>
                <Button variant="secondary" onClick={stopCamera}>Stop Camera</Button>
              </>
            )}
            <Button
              variant="secondary"
              onClick={() => setAngleIdx((i) => (i + 1) % ANGLE_PROMPTS.length)}
            >
              <RefreshCw className="h-4 w-4" /> Next Angle
            </Button>
          </div>

          {lastQuality && (
            <div className="grid grid-cols-3 gap-3 text-xs bg-slate-50 rounded-lg p-3 border border-slate-100">
              <div><span className="text-slate-500">Faces:</span> <strong>{lastQuality.face_count}</strong></div>
              <div><span className="text-slate-500">Sharpness:</span> <strong>{lastQuality.blur_score}</strong></div>
              <div><span className="text-slate-500">Brightness:</span> <strong>{lastQuality.brightness}</strong></div>
            </div>
          )}
        </Card>

        {/* Captured Samples */}
        <Card className="p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Captured Samples ({samples.length})</h2>
              {currentStudent?.face_registered && <Badge tone="emerald">Registered</Badge>}
            </div>

            <div className="grid grid-cols-2 gap-2">
              {ANGLE_PROMPTS.map((p) => {
                const done = samples.some((s) => s.angle_label === p.key);
                return (
                  <div
                    key={p.key}
                    className={`px-2.5 py-2 rounded-lg text-[11px] font-medium border flex items-center gap-1.5 ${
                      done ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-slate-50 border-slate-200 text-slate-500'
                    }`}
                  >
                    <CheckCircle2 className={`h-3.5 w-3.5 ${done ? 'text-emerald-600' : 'text-slate-300'}`} />
                    {p.label}
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2 max-h-64 overflow-y-auto">
              {samples.map((s, idx) => (
                <div key={idx} className="relative rounded-lg overflow-hidden border border-slate-200 group">
                  <img src={s.image_base64} alt={s.angle_label} className="w-full h-24 object-cover" />
                  <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-slate-900/70 text-white text-[10px] capitalize">
                    {s.angle_label}
                  </span>
                  <button
                    onClick={() => setSamples((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute top-1 right-1 p-1 rounded bg-rose-600 text-white opacity-0 group-hover:opacity-100 transition"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <Button
            onClick={() => void handleSaveProfile()}
            disabled={samples.length === 0 || !selectedId}
            loading={busy}
            className="w-full bg-emerald-600 hover:bg-emerald-700"
          >
            <UploadCloud className="h-4 w-4" /> Save Face Profile ({samples.length})
          </Button>
        </Card>
      </div>
    </div>
  );
};
