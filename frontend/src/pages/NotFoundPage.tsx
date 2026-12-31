import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, FileQuestion } from 'lucide-react';
import { Button } from '../components/ui';

export const NotFoundPage: React.FC = () => (
  <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
    <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-sm p-8 text-center space-y-4">
      <div className="h-14 w-14 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
        <FileQuestion className="h-7 w-7" />
      </div>
      <h1 className="text-3xl font-bold text-slate-900">404</h1>
      <p className="text-base font-semibold text-slate-800">Page Not Found</p>
      <p className="text-sm text-slate-500">
        The requested URL does not match any portal route. Choose a portal below or return home.
      </p>
      <div className="flex flex-wrap justify-center gap-2 pt-2">
        <Link to="/">
          <Button variant="primary">
            <ArrowLeft className="h-4 w-4" /> Home
          </Button>
        </Link>
        <Link to="/admin/login">
          <Button variant="secondary">Admin</Button>
        </Link>
        <Link to="/teachers/login">
          <Button variant="secondary">Faculty</Button>
        </Link>
        <Link to="/students/login">
          <Button variant="secondary">Student</Button>
        </Link>
      </div>
    </div>
  </div>
);
