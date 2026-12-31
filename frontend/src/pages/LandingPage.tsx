import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, GraduationCap, ScanFace, ArrowRight, Radio, Lock } from 'lucide-react';

export const LandingPage: React.FC = () => {
  const portals = [
    {
      title: 'Admin Portal',
      path: '/admin/login',
      description: 'Manage departments, courses, semesters, subjects, faculty, students, live monitoring, and CSV/PDF reports.',
      icon: <ShieldCheck className="h-7 w-7 text-indigo-600" />,
      accent: 'hover:border-indigo-400 hover:shadow-indigo-100',
      badge: 'bg-indigo-50 text-indigo-700',
      routeLabel: '/admin',
    },
    {
      title: 'Faculty Portal',
      path: '/teachers/login',
      description: 'Register students, capture multi-angle face profiles, run lecture attendance sessions, and log manual corrections.',
      icon: <ScanFace className="h-7 w-7 text-teal-600" />,
      accent: 'hover:border-teal-400 hover:shadow-teal-100',
      badge: 'bg-teal-50 text-teal-700',
      routeLabel: '/teachers',
    },
    {
      title: 'Student Portal',
      path: '/students/login',
      description: 'View your profile, today’s lecture attendance sessions, and complete daily, weekly, and monthly history.',
      icon: <GraduationCap className="h-7 w-7 text-sky-600" />,
      accent: 'hover:border-sky-400 hover:shadow-sky-100',
      badge: 'bg-sky-50 text-sky-700',
      routeLabel: '/students',
    },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white flex flex-col">
      <header className="px-6 lg:px-12 py-6 flex items-center justify-between border-b border-white/10">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-indigo-600 flex items-center justify-center shadow-lg">
            <ScanFace className="h-6 w-6 text-white" />
          </div>
          <div>
            <h1 className="text-base font-bold leading-tight">Smart Attendance</h1>
            <p className="text-xs text-slate-400">Face Recognition Management System</p>
          </div>
        </div>
        <div className="hidden sm:flex items-center gap-4 text-xs text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <Radio className="h-3.5 w-3.5 text-emerald-400" />
            Realtime Sync
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-indigo-400" />
            RLS Protected
          </span>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center px-6 py-16 max-w-6xl mx-auto w-full">
        <div className="text-center max-w-2xl mb-14">
          <span className="inline-block px-3 py-1 rounded-full bg-white/10 text-indigo-200 text-xs font-medium mb-4">
            College Attendance Management ERP
          </span>
          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight">
            Smart Face Recognition College Attendance System
          </h2>
          <p className="mt-4 text-slate-300 text-sm sm:text-base leading-relaxed">
            Three independent role-based portals powered by React, FastAPI, OpenCV, and Supabase PostgreSQL with encrypted biometric embeddings and live administrator synchronization.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full">
          {portals.map((p) => (
            <Link
              key={p.path}
              to={p.path}
              className={`group bg-white text-slate-900 rounded-2xl p-7 border-2 border-transparent shadow-xl transition-all duration-200 flex flex-col justify-between ${p.accent}`}
            >
              <div>
                <div className="flex items-center justify-between mb-5">
                  <div className="h-14 w-14 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-center">
                    {p.icon}
                  </div>
                  <span className={`px-2.5 py-1 rounded-full text-xs font-mono font-semibold ${p.badge}`}>
                    {p.routeLabel}
                  </span>
                </div>
                <h3 className="text-xl font-bold">{p.title}</h3>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">{p.description}</p>
              </div>
              <div className="mt-6 flex items-center gap-2 text-sm font-semibold text-slate-900 group-hover:translate-x-1 transition-transform">
                Enter Portal
                <ArrowRight className="h-4 w-4" />
              </div>
            </Link>
          ))}
        </div>
      </main>

      <footer className="px-6 py-5 text-center text-xs text-slate-400 border-t border-white/10">
        No face recognition system guarantees 100% accuracy in every condition. Teacher verification is built into every attendance stage.
      </footer>
    </div>
  );
};
