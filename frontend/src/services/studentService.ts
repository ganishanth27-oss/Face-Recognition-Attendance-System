import { apiFetch } from './api';
import type { AttendanceStatus, Student } from '../types';

export const studentService = {
  profile: () => apiFetch<{ student: Student }>('/students/profile'),

  todayAttendance: () =>
    apiFetch<{
      date: string;
      stages: {
        stage_id: string;
        stage_number: number;
        name: string;
        start_time: string;
        end_time: string;
        status: AttendanceStatus;
        marked_at: string | null;
        is_manually_modified: boolean;
      }[];
    }>('/students/attendance/today'),

  history: (period: 'daily' | 'weekly' | 'monthly') =>
    apiFetch<{
      period: string;
      start_date: string;
      end_date: string;
      summary: {
        total_present_records: number;
        total_absent_records: number;
        total_excused_records: number;
        total_pending_records: number;
        present_days: number;
        absent_days: number;
        attendance_percentage: number;
      };
      daily_summary: {
        date: string;
        present: number;
        absent: number;
        late: number;
        excused: number;
        pending: number;
        records: any[];
      }[];
      records: any[];
    }>(`/students/attendance/history?period=${period}`),
};
