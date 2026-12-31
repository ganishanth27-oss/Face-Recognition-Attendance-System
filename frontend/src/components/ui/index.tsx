import React from 'react';
import { Loader2, X } from 'lucide-react';
import { cn } from '../../utils/cn';
import type { AttendanceStatus } from '../../types';

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
    size?: 'sm' | 'md' | 'lg';
    loading?: boolean;
  }
> = ({ variant = 'primary', size = 'md', loading, className, children, disabled, ...props }) => {
  const variants = {
    primary: 'bg-slate-900 text-white hover:bg-slate-800 shadow-sm',
    secondary: 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50',
    danger: 'bg-rose-600 text-white hover:bg-rose-700 shadow-sm',
    success: 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm',
    ghost: 'text-slate-600 hover:bg-slate-100',
  };
  const sizes = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2 text-sm',
    lg: 'px-5 py-2.5 text-base',
  };
  return (
    <button
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition focus:outline-none focus:ring-2 focus:ring-slate-400 focus:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
};

export const Card: React.FC<{ className?: string; children: React.ReactNode }> = ({ className, children }) => (
  <div className={cn('bg-white rounded-xl border border-slate-200/80 shadow-sm', className)}>
    {children}
  </div>
);

export const Input: React.FC<
  React.InputHTMLAttributes<HTMLInputElement> & { label?: string; error?: string }
> = ({ label, error, className, ...props }) => (
  <label className="block space-y-1.5">
    {label && <span className="text-xs font-semibold text-slate-700">{label}</span>}
    <input
      className={cn(
        'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200',
        error && 'border-rose-400 focus:border-rose-500 focus:ring-rose-100',
        className
      )}
      {...props}
    />
    {error && <span className="text-xs text-rose-600">{error}</span>}
  </label>
);

export const Select: React.FC<
  React.SelectHTMLAttributes<HTMLSelectElement> & { label?: string; error?: string }
> = ({ label, error, className, children, ...props }) => (
  <label className="block space-y-1.5">
    {label && <span className="text-xs font-semibold text-slate-700">{label}</span>}
    <select
      className={cn(
        'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200',
        error && 'border-rose-400',
        className
      )}
      {...props}
    >
      {children}
    </select>
    {error && <span className="text-xs text-rose-600">{error}</span>}
  </label>
);

export const Badge: React.FC<{
  tone?: 'slate' | 'emerald' | 'rose' | 'amber' | 'blue' | 'indigo';
  children: React.ReactNode;
  className?: string;
}> = ({ tone = 'slate', children, className }) => {
  const tones = {
    slate: 'bg-slate-100 text-slate-700',
    emerald: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
    rose: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200',
    amber: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200',
    blue: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200',
    indigo: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200',
  };
  return (
    <span className={cn('inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium', tones[tone], className)}>
      {children}
    </span>
  );
};

export const StatusBadge: React.FC<{ status: AttendanceStatus | string }> = ({ status }) => {
  const map: Record<string, { tone: 'emerald' | 'rose' | 'amber' | 'blue' | 'slate' | 'indigo'; label: string }> = {
    present: { tone: 'emerald', label: 'Present' },
    absent: { tone: 'rose', label: 'Absent' },
    late: { tone: 'amber', label: 'Late' },
    excused: { tone: 'blue', label: 'Excused' },
    pending: { tone: 'slate', label: 'Pending' },
    completed: { tone: 'emerald', label: 'Completed' },
    in_progress: { tone: 'amber', label: 'In Progress' },
    locked: { tone: 'indigo', label: 'Locked' },
  };
  const cfg = map[status] || { tone: 'slate', label: status };
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
};

export const StatCard: React.FC<{
  title: string;
  value: string | number;
  subtitle?: string;
  icon: React.ReactNode;
  accent?: string;
}> = ({ title, value, subtitle, icon, accent = 'bg-slate-100 text-slate-700' }) => (
  <Card className="p-5 flex items-start justify-between gap-4">
    <div className="min-w-0">
      <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">{title}</p>
      <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">{value}</p>
      {subtitle && <p className="mt-1 text-xs text-slate-500">{subtitle}</p>}
    </div>
    <div className={cn('h-10 w-10 rounded-xl flex items-center justify-center shrink-0', accent)}>
      {icon}
    </div>
  </Card>
);

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  maxWidth?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, maxWidth = 'max-w-lg', children }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
      <div className={cn('w-full bg-white rounded-2xl shadow-xl border border-slate-200 max-h-[90vh] flex flex-col', maxWidth)}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <h3 className="text-base font-semibold text-slate-900">{title}</h3>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
    <div className="h-12 w-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
      {icon}
    </div>
    <h4 className="text-sm font-semibold text-slate-800">{title}</h4>
    <p className="mt-1 text-xs text-slate-500 max-w-sm">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const LoadingScreen: React.FC<{ label?: string }> = ({ label = 'Loading...' }) => (
  <div className="flex flex-col items-center justify-center py-16 text-slate-500 gap-3">
    <Loader2 className="h-7 w-7 animate-spin text-slate-700" />
    <span className="text-sm">{label}</span>
  </div>
);

export const ConfirmModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  warning?: string;
  confirmLabel?: string;
  confirmVariant?: 'danger' | 'primary';
  loading?: boolean;
}> = ({
  open,
  onClose,
  onConfirm,
  title,
  message,
  warning,
  confirmLabel = 'Confirm',
  confirmVariant = 'danger',
  loading = false,
}) => (
  <Modal open={open} onClose={onClose} title={title} maxWidth="max-w-md">
    <div className="space-y-4">
      <p className="text-sm text-slate-700 leading-relaxed">{message}</p>
      {warning && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs text-amber-800">
          {warning}
        </div>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>
          Cancel
        </Button>
        <Button type="button" variant={confirmVariant} onClick={onConfirm} loading={loading}>
          {confirmLabel}
        </Button>
      </div>
    </div>
  </Modal>
);
