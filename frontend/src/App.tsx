import React from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { ProtectedRoute } from './components/layout/ProtectedRoute';
import { LandingPage } from './pages/LandingPage';
import { PortalLoginPage } from './pages/auth/PortalLoginPage';
import { AdminPortal } from './pages/admin/AdminPortal';
import { TeacherPortal } from './pages/teachers/TeacherPortal';
import { StudentPortal } from './pages/students/StudentPortal';
import { NotFoundPage } from './pages/NotFoundPage';

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />

          {/* Admin Portal */}
          <Route path="/admin/login" element={<PortalLoginPage role="admin" />} />
          <Route
            path="/admin/*"
            element={
              <ProtectedRoute allowedRoles={['admin']} redirectTo="/admin/login">
                <AdminPortal />
              </ProtectedRoute>
            }
          />

          {/* Teacher Portal */}
          <Route path="/teachers/login" element={<PortalLoginPage role="teacher" />} />
          <Route
            path="/teachers/*"
            element={
              <ProtectedRoute allowedRoles={['teacher', 'admin']} redirectTo="/teachers/login">
                <TeacherPortal />
              </ProtectedRoute>
            }
          />

          {/* Student Portal */}
          <Route path="/students/login" element={<PortalLoginPage role="student" />} />
          <Route
            path="/students/*"
            element={
              <ProtectedRoute allowedRoles={['student', 'admin']} redirectTo="/students/login">
                <StudentPortal />
              </ProtectedRoute>
            }
          />

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
