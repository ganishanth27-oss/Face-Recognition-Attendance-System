import { apiDownload, apiFetch } from './api';
import type {
  ActivityLog,
  AttendanceSession,
  AttendanceStage,
  AttendanceStatus,
  FaceQualityResult,
  RecognitionResponse,
  RosterItem,
  Student,
  TeacherAssignment,
  VerificationMethod,
} from '../types';

export const teacherService = {
  dashboard: () =>
    apiFetch<{
      teacher_name: string;
      assignments: TeacherAssignment[];
      total_students: number;
      face_registered_count: number;
      sessions_today: AttendanceSession[];
      recent_activities: ActivityLog[];
      stages: AttendanceStage[];
      date: string;
    }>('/teachers/dashboard'),

  listAssignments: () => apiFetch<{ assignments: TeacherAssignment[] }>('/teachers/assignments'),

  listStudents: (params?: { class_id?: string; section_id?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.class_id) qs.set('class_id', params.class_id);
    if (params?.section_id) qs.set('section_id', params.section_id);
    if (params?.search) qs.set('search', params.search);
    const q = qs.toString();
    return apiFetch<{ students: Student[] }>(`/teachers/students${q ? `?${q}` : ''}`);
  },

  addStudent: (data: Record<string, unknown>) =>
    apiFetch<{ student: Student; login_id: string }>('/teachers/students', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateStudent: (id: string, data: Record<string, unknown>) =>
    apiFetch<{ student: Student }>(`/teachers/students/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  deactivateStudent: (id: string, hardDelete = false) =>
    apiFetch<{ message: string }>(`/teachers/students/${id}?hard_delete=${hardDelete}`, { method: 'DELETE' }),

  exportAttendance: (
    params: {
      format: 'xlsx' | 'csv' | 'pdf';
      class_id?: string;
      section_id?: string;
      start_date?: string;
      end_date?: string;
      status?: string;
      student_id?: string;
    }
  ) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    return apiDownload(
      `/teachers/export?${qs.toString()}`,
      `faculty_attendance_${params.start_date || 'report'}.${params.format}`
    );
  },

  classroomStart: (data: {
    session_id: string;
    class_id: string;
    section_id: string;
    subject_id?: string;
    min_confirm_frames?: number;
  }) =>
    apiFetch('/face/classroom/start', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  classroomProcessFrame: (data: { session_id: string; image_base64: string }) =>
    apiFetch('/face/classroom/process-frame', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  classroomStatus: (sessionId: string) => apiFetch(`/face/classroom/${sessionId}/status`),

  classroomStop: (sessionId: string) =>
    apiFetch(`/face/classroom/${sessionId}/stop`, { method: 'POST' }),

  startAttendance: (data: {
    class_id: string;
    section_id: string;
    stage_id: string;
    attendance_date?: string;
  }) =>
    apiFetch<{ session: AttendanceSession; roster: RosterItem[] }>('/teachers/attendance/start', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  submitAttendance: (data: {
    session_id: string;
    records: {
      student_id: string;
      status: AttendanceStatus;
      verification_method: VerificationMethod;
      confidence_score?: number | null;
    }[];
    mark_complete: boolean;
    notes?: string;
  }) =>
    apiFetch<{ session: AttendanceSession }>('/teachers/attendance/submit', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  correctAttendance: (data: {
    student_id: string;
    session_id?: string;
    attendance_record_id?: string;
    stage_id?: string;
    attendance_date?: string;
    new_status: AttendanceStatus;
    reason: string;
  }) =>
    apiFetch('/teachers/attendance/correct', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  attendanceHistory: (params?: { class_id?: string; section_id?: string; attendance_date?: string }) => {
    const qs = new URLSearchParams();
    if (params?.class_id) qs.set('class_id', params.class_id);
    if (params?.section_id) qs.set('section_id', params.section_id);
    if (params?.attendance_date) qs.set('attendance_date', params.attendance_date);
    const q = qs.toString();
    return apiFetch<{ sessions: AttendanceSession[] }>(`/teachers/attendance/history${q ? `?${q}` : ''}`);
  },

  sessionDetail: (sessionId: string) =>
    apiFetch<{ session: AttendanceSession; records: any[] }>(`/teachers/attendance/sessions/${sessionId}`),

  // Face APIs
  modelInfo: () => apiFetch<{ model_name: string; model_version: string; note: string }>('/face/model-info'),
  detectFace: (image_base64: string) =>
    apiFetch<FaceQualityResult>('/face/detect', {
      method: 'POST',
      body: JSON.stringify({ image_base64 }),
    }),
  registerFace: (data: {
    student_id: string;
    samples: { image_base64: string; angle_label: string }[];
    replace_existing: boolean;
  }) =>
    apiFetch<{
      face_profile_id: string;
      registered_count: number;
      rejected_count: number;
      rejected_samples: any[];
      average_quality: number;
      model_name: string;
    }>('/face/register', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  recognizeFace: (data: {
    session_id?: string;
    class_id: string;
    section_id: string;
    images_base64: string[];
    stage_id?: string;
    auto_mark?: boolean;
  }) =>
    apiFetch<RecognitionResponse>('/face/recognize', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};
