export type UserRole = 'admin' | 'teacher' | 'student';
export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused' | 'pending';
export type VerificationMethod = 'face_auto' | 'face_confirmed' | 'manual';
export type SessionStatus = 'in_progress' | 'completed' | 'locked';
export type RecognitionState = 'recognized' | 'needs_verification' | 'not_recognized';

export interface UserProfile {
  id: string;
  role: UserRole;
  login_id: string;
  full_name: string;
  email?: string | null;
  mobile?: string | null;
  avatar_url?: string | null;
  is_active: boolean;
  teacher_id?: string | null;
  student_id?: string | null;
}

export interface ClassItem {
  id: string;
  name: string;
  display_order: number;
  description?: string | null;
  is_active: boolean;
  student_count?: number;
  sections?: SectionItem[];
}

export interface SectionItem {
  id: string;
  class_id: string;
  name: string;
  capacity?: number | null;
  is_active: boolean;
  student_count?: number;
  teachers?: string[];
}

export interface TeacherAssignment {
  id?: string;
  teacher_id?: string;
  class_id: string;
  section_id: string;
  is_class_teacher?: boolean;
  classes?: { id?: string; name: string };
  sections?: { id?: string; name: string };
}

export interface Teacher {
  id: string;
  profile_id: string;
  employee_id: string;
  full_name: string;
  email: string;
  mobile?: string | null;
  login_id: string;
  department?: string | null;
  is_active: boolean;
  created_at: string;
  assignments?: TeacherAssignment[];
}

export interface Student {
  id: string;
  profile_id?: string | null;
  full_name: string;
  roll_number: string;
  admission_number: string;
  class_id: string;
  section_id: string;
  gender?: 'male' | 'female' | 'other' | null;
  date_of_birth?: string | null;
  parent_name: string;
  parent_mobile: string;
  photo_path?: string | null;
  photo_url?: string | null;
  face_registered: boolean;
  is_active: boolean;
  created_at?: string;
  classes?: { name: string };
  sections?: { name: string };
}

export interface AttendanceStage {
  id: string;
  stage_number: number;
  name: string;
  start_time: string;
  end_time: string;
  is_active: boolean;
}

export interface AttendanceSession {
  id: string;
  class_id: string;
  section_id: string;
  stage_id: string;
  teacher_id: string;
  attendance_date: string;
  status: SessionStatus;
  total_students: number;
  present_count: number;
  absent_count: number;
  late_count: number;
  excused_count: number;
  pending_count: number;
  started_at: string;
  completed_at?: string | null;
  notes?: string | null;
  classes?: { name: string };
  sections?: { name: string };
  teachers?: { full_name: string };
  attendance_stages?: { stage_number: number; name: string; start_time?: string; end_time?: string };
}

export interface RosterItem extends Student {
  attendance_record_id?: string | null;
  status: AttendanceStatus;
  verification_method?: VerificationMethod | null;
  confidence_score?: number | null;
  is_manually_modified?: boolean;
  marked_at?: string | null;
}

export interface ActivityLog {
  id: string;
  teacher_id?: string | null;
  actor_profile_id?: string | null;
  actor_name?: string | null;
  action: string;
  student_id?: string | null;
  student_name?: string | null;
  class_id?: string | null;
  section_id?: string | null;
  previous_value?: Record<string, unknown> | null;
  new_value?: Record<string, unknown> | null;
  reason?: string | null;
  created_at: string;
  classes?: { name: string };
  sections?: { name: string };
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  teacher_name?: string | null;
  action?: string | null;
  student_name?: string | null;
  class_name?: string | null;
  section_name?: string | null;
  is_read: boolean;
  created_at: string;
}

export interface FaceQualityResult {
  valid: boolean;
  face_count: number;
  blur_score: number;
  brightness: number;
  face_area_ratio: number;
  quality_score: number;
  issues: string[];
  bbox?: number[] | null;
  model_name?: string;
}

export interface RecognitionCandidate {
  student_id: string;
  full_name: string;
  roll_number: string;
  confidence: number;
}

export interface RecognitionResponse {
  state: RecognitionState;
  matched_student: {
    id: string;
    full_name: string;
    roll_number: string;
    admission_number: string;
    photo_url?: string | null;
  } | null;
  confidence: number;
  frames_used?: number;
  candidates: RecognitionCandidate[];
  issues: string[];
  message?: string;
  marked_status?: AttendanceStatus;
  duplicate_prevented?: boolean;
  thresholds: { high: number; low: number };
  model_name?: string;
}
