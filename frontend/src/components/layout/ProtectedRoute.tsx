import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import type { UserRole } from '../../types';
import { LoadingScreen } from '../ui';

export const ProtectedRoute: React.FC<{
  allowedRoles: UserRole[];
  redirectTo: string;
  children: React.ReactNode;
}> = ({ allowedRoles, redirectTo, children }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <LoadingScreen label="Verifying secure session..." />
      </div>
    );
  }

  if (!user || !allowedRoles.includes(user.role)) {
    return <Navigate to={redirectTo} replace />;
  }

  return <>{children}</>;
};
