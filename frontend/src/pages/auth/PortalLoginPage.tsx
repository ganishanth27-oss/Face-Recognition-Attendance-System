import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, GraduationCap, ScanFace, ShieldCheck, AlertCircle } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import type { UserRole } from '../../types';
import { Button, Input } from '../../components/ui';

const portalConfig: Record<
  UserRole,
  {
    title: string;
    subtitle: string;
    target: string;
    idLabel: string;
    idPlaceholder: string;
    bg: string;
    icon: React.ReactNode;
    btnClass: string;
  }
> = {
  admin: {
    title: 'Admin Portal Login',
    subtitle: 'Sign in with your Supabase Authentication college admin email and password',
    target: '/admin',
    idLabel: 'Admin Email',
    idPlaceholder: 'admin@college.edu',
    bg: 'from-slate-900 via-indigo-950 to-slate-900',
    icon: <ShieldCheck className="h-7 w-7 text-indigo-600" />,
    btnClass: 'bg-indigo-600 hover:bg-indigo-700 text-white',
  },
  teacher: {
    title: 'Faculty Portal Login',
    subtitle: 'Use the Faculty Login ID and password issued by your college administrator',
    target: '/teachers',
    idLabel: 'Faculty Login ID',
    idPlaceholder: 'FAC101',
    bg: 'from-teal-950 via-slate-900 to-teal-950',
    icon: <ScanFace className="h-7 w-7 text-teal-600" />,
    btnClass: 'bg-teal-600 hover:bg-teal-700 text-white',
  },
  student: {
    title: 'Student Portal Login',
    subtitle: 'View your lecture attendance sessions and semester history',
    target: '/students',
    idLabel: 'Student Login ID',
    idPlaceholder: 'STU1001',
    bg: 'from-sky-950 via-slate-900 to-sky-950',
    icon: <GraduationCap className="h-7 w-7 text-sky-600" />,
    btnClass: 'bg-sky-600 hover:bg-sky-700 text-white',
  },
};

export const PortalLoginPage: React.FC<{ role: UserRole }> = ({ role }) => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const cfg = portalConfig[role];

  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(loginId.trim(), password, role);
      navigate(cfg.target, { replace: true });
    } catch (err: any) {
      setError(err?.message || 'Unable to sign in. Verify your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={`min-h-screen bg-gradient-to-br ${cfg.bg} flex items-center justify-center p-4`}>
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-8">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 mb-6"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Portal Selection
        </Link>

        <div className="flex items-center gap-4 mb-6">
          <div className="h-14 w-14 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-center shrink-0">
            {cfg.icon}
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">{cfg.title}</h1>
            <p className="text-xs text-slate-500 mt-0.5">{cfg.subtitle}</p>
          </div>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2.5 text-xs text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label={cfg.idLabel}
            type={role === 'admin' ? 'email' : 'text'}
            placeholder={cfg.idPlaceholder}
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            required
            autoComplete={role === 'admin' ? 'email' : 'username'}
          />
          <Input
            label="Password"
            type="password"
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
          />
          <Button type="submit" loading={submitting} className={`w-full py-2.5 ${cfg.btnClass}`}>
            Sign In to {role.charAt(0).toUpperCase() + role.slice(1)} Portal
          </Button>
        </form>

        <p className="mt-6 text-[11px] text-center text-slate-400">
          Protected by Supabase Authentication, Role-Based Access Control & Row Level Security.
        </p>
      </div>
    </div>
  );
};
