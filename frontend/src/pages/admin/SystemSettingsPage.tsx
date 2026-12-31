import React, { useEffect, useState } from 'react';
import { Clock, Save, Sliders } from 'lucide-react';
import { adminService } from '../../services/adminService';
import type { AttendanceStage } from '../../types';
import { Button, Card, Input, LoadingScreen } from '../../components/ui';

export const SystemSettingsPage: React.FC = () => {
  const [stages, setStages] = useState<AttendanceStage[]>([]);
  const [settings, setSettings] = useState<{ key: string; value: any; description?: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [stRes, setRes] = await Promise.all([adminService.listStages(), adminService.listSettings()]);
      setStages(stRes.stages || []);
      setSettings(setRes.settings || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const saveStage = async (st: AttendanceStage) => {
    await adminService.updateStage(st.id, {
      name: st.name,
      start_time: st.start_time,
      end_time: st.end_time,
    });
    setFeedback(`Saved Stage ${st.stage_number}: ${st.name}`);
  };

  const saveSetting = async (item: { key: string; value: any; description?: string }) => {
    await adminService.updateSetting(item.key, item.value, item.description);
    setFeedback(`Updated setting '${item.key}'`);
  };

  if (loading) return <LoadingScreen />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Stages & System Settings</h1>
        <p className="text-sm text-slate-500">Configure the four daily attendance stage names/timings and recognition confidence thresholds.</p>
      </div>

      {feedback && (
        <div className="px-4 py-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
          {feedback}
        </div>
      )}

      <Card className="p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
          <Clock className="h-4 w-4 text-indigo-600" /> Four Attendance Stages
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {stages.map((st, idx) => (
            <div key={st.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
              <p className="text-xs font-bold uppercase text-indigo-600">Stage {st.stage_number}</p>
              <Input
                label="Stage Name"
                value={st.name}
                onChange={(e) => {
                  const next = [...stages];
                  next[idx] = { ...st, name: e.target.value };
                  setStages(next);
                }}
              />
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Start Time"
                  type="time"
                  value={st.start_time.slice(0, 5)}
                  onChange={(e) => {
                    const next = [...stages];
                    next[idx] = { ...st, start_time: `${e.target.value}:00` };
                    setStages(next);
                  }}
                />
                <Input
                  label="End Time"
                  type="time"
                  value={st.end_time.slice(0, 5)}
                  onChange={(e) => {
                    const next = [...stages];
                    next[idx] = { ...st, end_time: `${e.target.value}:00` };
                    setStages(next);
                  }}
                />
              </div>
              <Button size="sm" onClick={() => void saveStage(st)} className="bg-indigo-600 hover:bg-indigo-700">
                <Save className="h-3.5 w-3.5" /> Save Stage {st.stage_number}
              </Button>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
          <Sliders className="h-4 w-4 text-indigo-600" /> Recognition & System Parameters
        </h2>
        <div className="divide-y divide-slate-100">
          {settings.map((s, idx) => (
            <div key={s.key} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-mono font-semibold text-slate-800">{s.key}</p>
                <p className="text-xs text-slate-500">{s.description}</p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  className="w-40 rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
                  value={typeof s.value === 'string' ? s.value : JSON.stringify(s.value)}
                  onChange={(e) => {
                    const raw = e.target.value;
                    let parsed: any = raw;
                    if (!Number.isNaN(Number(raw)) && raw.trim() !== '') {
                      parsed = Number(raw);
                    }
                    const next = [...settings];
                    next[idx] = { ...s, value: parsed };
                    setSettings(next);
                  }}
                />
                <Button size="sm" variant="secondary" onClick={() => void saveSetting(s)}>Save</Button>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
};
