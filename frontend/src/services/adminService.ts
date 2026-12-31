import { apiDownload, apiFetch } from './api';
import type {
  ActivityLog,
  AttendanceSession,
  AttendanceStage,
  ClassItem,
  NotificationItem,
  Student,
  Teacher,
} from '../types';

export const adminService = {
  dashboard: () =>
    apiFetch<{
      stats: {
        total_students: number;
        total_teachers: number;
        total_classes: number;
        total_departments?: number;
        total_subjects?: number;
        present_today: number;
        absent_today: number;
        attendance_percentage: number;
        pending_sessions: number;
        unread_notifications: number;
      };
      recent_activities: ActivityLog[];
      date: string;
    }>('/admin/dashboard'),

  listDepartments: () =>
    apiFetch<{ departments: { id: string; name: string; code: string; description?: string; is_active: boolean }[]; migration_required?: boolean }>('/admin/departments'),
  createDepartment: (data: { name: string; code: string; description?: string }) =>
    apiFetch('/admin/departments', { method: 'POST', body: JSON.stringify(data) }),
  updateDepartment: (id: string, data: Record<string, unknown>) =>
    apiFetch(`/admin/departments/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteDepartment: (id: string, hardDelete = false) =>
    apiFetch(`/admin/departments/${id}?hard_delete=${hardDelete}`, { method: 'DELETE' }),

  listSubjects: (params?: { department_id?: string; class_id?: string }) => {
    const qs = new URLSearchParams();
    if (params?.department_id) qs.set('department_id', params.department_id);
    if (params?.class_id) qs.set('class_id', params.class_id);
    const q = qs.toString();
    return apiFetch<{
      subjects: {
        id: string;
        name: string;
        code: string;
        credits: number;
        department_id?: string | null;
        class_id?: string | null;
        is_active: boolean;
        departments?: { name: string; code: string } | null;
        classes?: { name: string } | null;
      }[];
      migration_required?: boolean;
    }>(`/admin/subjects${q ? `?${q}` : ''}`);
  },
  createSubject: (data: { name: string; code: string; department_id?: string; class_id?: string; credits?: number }) =>
    apiFetch('/admin/subjects', { method: 'POST', body: JSON.stringify(data) }),
  updateSubject: (id: string, data: Record<string, unknown>) =>
    apiFetch(`/admin/subjects/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteSubject: (id: string, hardDelete = false) =>
    apiFetch(`/admin/subjects/${id}?hard_delete=${hardDelete}`, { method: 'DELETE' }),

  listTeachers: (search?: string) =>
    apiFetch<{ teachers: Teacher[] }>(`/admin/teachers${search ? `?search=${encodeURIComponent(search)}` : ''}`),
  createTeacher: (data: Record<string, unknown>) =>
    apiFetch('/admin/teachers', { method: 'POST', body: JSON.stringify(data) }),
  updateTeacher: (id: string, data: Record<string, unknown>) =>
    apiFetch(`/admin/teachers/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deactivateTeacher: (id: string, hardDelete = false) =>
    apiFetch(`/admin/teachers/${id}?hard_delete=${hardDelete}`, { method: 'DELETE' }),
  resetTeacherPassword: (id: string, new_password: string) =>
    apiFetch(`/admin/teachers/${id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ new_password }),
    }),
  assignTeacherClasses: (teacher_id: string, assignments: { class_id: string; section_id: string; is_class_teacher?: boolean }[]) =>
    apiFetch('/admin/teachers/assign', {
      method: 'POST',
      body: JSON.stringify({ teacher_id, assignments }),
    }),

  listClasses: () => apiFetch<{ classes: ClassItem[] }>('/admin/classes'),
  createClass: (data: { name: string; display_order?: number; description?: string }) =>
    apiFetch('/admin/classes', { method: 'POST', body: JSON.stringify(data) }),
  updateClass: (id: string, data: Record<string, unknown>) =>
    apiFetch(`/admin/classes/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteClass: (id: string) => apiFetch(`/admin/classes/${id}`, { method: 'DELETE' }),
  createSection: (data: { class_id: string; name: string; capacity?: number }) =>
    apiFetch('/admin/sections', { method: 'POST', body: JSON.stringify(data) }),
  deleteSection: (id: string) => apiFetch(`/admin/sections/${id}`, { method: 'DELETE' }),

  listStudents: (params?: { class_id?: string; section_id?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.class_id) qs.set('class_id', params.class_id);
    if (params?.section_id) qs.set('section_id', params.section_id);
    if (params?.search) qs.set('search', params.search);
    const q = qs.toString();
    return apiFetch<{ students: Student[] }>(`/admin/students${q ? `?${q}` : ''}`);
  },
  updateStudent: (id: string, data: Record<string, unknown>) =>
    apiFetch(`/admin/students/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteStudent: (id: string, hardDelete = false) =>
    apiFetch(`/admin/students/${id}?hard_delete=${hardDelete}`, { method: 'DELETE' }),
  listArchivedStudents: () =>
    apiFetch<{ students: Student[] }>('/admin/students/archived'),
  restoreStudent: (id: string) =>
    apiFetch<{ restored: boolean; message: string }>(`/admin/students/${id}/restore`, { method: 'POST' }),

  monitorAttendance: (params?: { attendance_date?: string; class_id?: string; section_id?: string }) => {
    const qs = new URLSearchParams();
    if (params?.attendance_date) qs.set('attendance_date', params.attendance_date);
    if (params?.class_id) qs.set('class_id', params.class_id);
    if (params?.section_id) qs.set('section_id', params.section_id);
    const q = qs.toString();
    return apiFetch<{
      date: string;
      sessions: AttendanceSession[];
      stages: AttendanceStage[];
      recent_corrections: any[];
    }>(`/admin/attendance${q ? `?${q}` : ''}`);
  },

  listStages: () => apiFetch<{ stages: AttendanceStage[] }>('/admin/stages'),
  updateStage: (id: string, data: Record<string, unknown>) =>
    apiFetch(`/admin/stages/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  listSettings: () => apiFetch<{ settings: { key: string; value: any; description?: string }[] }>('/admin/settings'),
  updateSetting: (key: string, value: unknown, description?: string) =>
    apiFetch(`/admin/settings/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify({ value, description }),
    }),

  listActivity: (params?: { teacher_id?: string; action?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.teacher_id) qs.set('teacher_id', params.teacher_id);
    if (params?.action) qs.set('action', params.action);
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString();
    return apiFetch<{ logs: ActivityLog[] }>(`/admin/activity${q ? `?${q}` : ''}`);
  },

  listNotifications: () => apiFetch<{ notifications: NotificationItem[] }>('/admin/notifications'),
  markNotificationRead: (id: string) =>
    apiFetch(`/admin/notifications/${id}/read`, { method: 'POST' }),
  deleteNotification: (id: string) =>
    apiFetch(`/admin/notifications/${id}`, { method: 'DELETE' }),
  clearReadNotifications: () =>
    apiFetch('/admin/notifications', { method: 'DELETE' }),

  getReport: (params: Record<string, string | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    return apiFetch<{
      report_type: string;
      start_date: string;
      end_date: string;
      headers: string[];
      rows: string[][];
      total: number;
    }>(`/admin/reports?${qs.toString()}`);
  },

  exportReport: (params: Record<string, string | undefined>, format: 'csv' | 'pdf') => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    qs.set('export', format);
    return apiDownload(`/admin/reports?${qs.toString()}`, `attendance_${params.report_type || 'daily'}.${format}`);
  },
};
