import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { LogOut, Menu, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { cn } from '../../utils/cn';

export interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  end?: boolean;
}

interface PortalLayoutProps {
  portalTitle: string;
  portalSubtitle: string;
  loginPath: string;
  navItems: NavItem[];
  theme: 'admin' | 'teacher' | 'student';
  headerExtra?: React.ReactNode;
  children: React.ReactNode;
}

const themeStyles = {
  admin: {
    sidebar: 'bg-slate-900 text-slate-100',
    accent: 'bg-indigo-600 text-white',
    activeLink: 'bg-indigo-600/90 text-white shadow-sm',
    inactiveLink: 'text-slate-300 hover:bg-slate-800 hover:text-white',
    badge: 'bg-indigo-500/20 text-indigo-200',
  },
  teacher: {
    sidebar: 'bg-teal-950 text-teal-50',
    accent: 'bg-teal-600 text-white',
    activeLink: 'bg-teal-600 text-white shadow-sm',
    inactiveLink: 'text-teal-200/80 hover:bg-teal-900 hover:text-white',
    badge: 'bg-emerald-500/20 text-emerald-200',
  },
  student: {
    sidebar: 'bg-sky-950 text-sky-50',
    accent: 'bg-sky-600 text-white',
    activeLink: 'bg-sky-600 text-white shadow-sm',
    inactiveLink: 'text-sky-200/80 hover:bg-sky-900 hover:text-white',
    badge: 'bg-sky-500/20 text-sky-200',
  },
};

export const PortalLayout: React.FC<PortalLayoutProps> = ({
  portalTitle,
  portalSubtitle,
  loginPath,
  navItems,
  theme,
  headerExtra,
  children,
}) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const s = themeStyles[theme];

  const handleLogout = async () => {
    await logout();
    navigate(loginPath, { replace: true });
  };

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          'fixed lg:static inset-y-0 left-0 z-40 w-64 flex flex-col transition-transform duration-200 ease-out shrink-0',
          s.sidebar,
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        )}
      >
        <div className="flex items-center justify-between px-5 py-5 border-b border-white/10">
          <div>
            <div className="flex items-center gap-2">
              <span className={cn('px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider', s.badge)}>
                {theme}
              </span>
              <span className="text-sm font-bold tracking-tight">{portalTitle}</span>
            </div>
            <p className="text-xs text-white/60 mt-1">{portalSubtitle}</p>
          </div>
          <button
            className="lg:hidden text-white/70 hover:text-white"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition',
                  isActive ? s.activeLink : s.inactiveLink
                )
              }
            >
              {item.icon}
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="p-4 border-t border-white/10">
          <div className="flex items-center gap-3 mb-3 px-1">
            <div className={cn('h-9 w-9 rounded-full flex items-center justify-center font-bold text-sm shrink-0', s.accent)}>
              {user?.full_name?.charAt(0).toUpperCase() || 'U'}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">{user?.full_name}</p>
              <p className="text-xs text-white/60 truncate">{user?.login_id}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/20 text-white transition"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-sm font-medium text-slate-500 hidden sm:inline">
              Smart Face Recognition College Attendance System
            </span>
          </div>
          <div className="flex items-center gap-3">{headerExtra}</div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-[1400px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
};
