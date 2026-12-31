-- =============================================================================
-- Smart Face Recognition Attendance Management System
-- Migration 001: Initial Schema, Indexes, Triggers, RPC Functions, RLS, Storage
-- =============================================================================

-- Required extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- -----------------------------------------------------------------------------
-- ENUMS
-- -----------------------------------------------------------------------------
DO $$ BEGIN
    CREATE TYPE user_role AS ENUM ('admin', 'teacher', 'student');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE attendance_status AS ENUM ('present', 'absent', 'late', 'excused', 'pending');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE verification_method AS ENUM ('face_auto', 'face_confirmed', 'manual');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE session_status AS ENUM ('in_progress', 'completed', 'locked');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- -----------------------------------------------------------------------------
-- 1. PROFILES (extends auth.users)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
    id              UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    role            user_role NOT NULL,
    login_id        TEXT NOT NULL UNIQUE,
    full_name       TEXT NOT NULL,
    email           TEXT UNIQUE,
    mobile          TEXT,
    avatar_url      TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_profiles_login_id ON public.profiles(login_id);

-- -----------------------------------------------------------------------------
-- 2. CLASSES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.classes (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            TEXT NOT NULL UNIQUE,               -- e.g., LKG, UKG, 1st .. 12th
    display_order   INTEGER NOT NULL DEFAULT 0,
    description     TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_classes_display_order ON public.classes(display_order);

-- -----------------------------------------------------------------------------
-- 3. SECTIONS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sections (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    class_id        UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,                      -- e.g., A, B, C, D
    capacity        INTEGER,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (class_id, name)
);

CREATE INDEX IF NOT EXISTS idx_sections_class_id ON public.sections(class_id);

-- -----------------------------------------------------------------------------
-- 4. TEACHERS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.teachers (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id      UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
    employee_id     TEXT NOT NULL UNIQUE,
    full_name       TEXT NOT NULL,
    email           TEXT NOT NULL UNIQUE,
    mobile          TEXT,
    login_id        TEXT NOT NULL UNIQUE,
    department      TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_teachers_employee_id ON public.teachers(employee_id);
CREATE INDEX IF NOT EXISTS idx_teachers_login_id ON public.teachers(login_id);
CREATE INDEX IF NOT EXISTS idx_teachers_active ON public.teachers(is_active);

-- -----------------------------------------------------------------------------
-- 5. TEACHER ASSIGNMENTS (many-to-many teachers <-> class + section)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.teacher_assignments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id      UUID NOT NULL REFERENCES public.teachers(id) ON DELETE CASCADE,
    class_id        UUID NOT NULL REFERENCES public.classes(id) ON DELETE CASCADE,
    section_id      UUID NOT NULL REFERENCES public.sections(id) ON DELETE CASCADE,
    is_class_teacher BOOLEAN NOT NULL DEFAULT FALSE,
    assigned_by     UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    assigned_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (teacher_id, class_id, section_id)
);

CREATE INDEX IF NOT EXISTS idx_teacher_assignments_teacher ON public.teacher_assignments(teacher_id);
CREATE INDEX IF NOT EXISTS idx_teacher_assignments_class_sec ON public.teacher_assignments(class_id, section_id);

-- -----------------------------------------------------------------------------
-- 6. STUDENTS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.students (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id      UUID UNIQUE REFERENCES public.profiles(id) ON DELETE SET NULL,
    full_name       TEXT NOT NULL,
    roll_number     TEXT NOT NULL,
    admission_number TEXT NOT NULL UNIQUE,
    class_id        UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
    section_id      UUID NOT NULL REFERENCES public.sections(id) ON DELETE RESTRICT,
    gender          TEXT CHECK (gender IN ('male', 'female', 'other', NULL)),
    date_of_birth   DATE,
    parent_name     TEXT NOT NULL,
    parent_mobile   TEXT NOT NULL,
    photo_path      TEXT,                               -- Supabase Storage object path
    face_registered BOOLEAN NOT NULL DEFAULT FALSE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (class_id, section_id, roll_number)
);

CREATE INDEX IF NOT EXISTS idx_students_class_sec ON public.students(class_id, section_id);
CREATE INDEX IF NOT EXISTS idx_students_roll ON public.students(roll_number);
CREATE INDEX IF NOT EXISTS idx_students_name ON public.students(full_name);
CREATE INDEX IF NOT EXISTS idx_students_active ON public.students(is_active);
CREATE INDEX IF NOT EXISTS idx_students_profile ON public.students(profile_id);

-- -----------------------------------------------------------------------------
-- 7. STUDENT CREDENTIALS (stores login_id mapping; password is NEVER stored in plain text)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.student_credentials (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id      UUID NOT NULL UNIQUE REFERENCES public.students(id) ON DELETE CASCADE,
    profile_id      UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
    login_id        TEXT NOT NULL UNIQUE,
    password_changed_at TIMESTAMPTZ,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_credentials_login ON public.student_credentials(login_id);

-- -----------------------------------------------------------------------------
-- 8. FACE PROFILES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.face_profiles (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id      UUID NOT NULL UNIQUE REFERENCES public.students(id) ON DELETE CASCADE,
    model_name      TEXT NOT NULL,
    model_version   TEXT NOT NULL DEFAULT '1.0',
    sample_count    INTEGER NOT NULL DEFAULT 0,
    quality_score   DOUBLE PRECISION,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    registered_by   UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    registered_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_face_profiles_student ON public.face_profiles(student_id);

-- -----------------------------------------------------------------------------
-- 9. FACE EMBEDDINGS (encrypted at rest by FastAPI using Fernet)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.face_embeddings (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    face_profile_id     UUID NOT NULL REFERENCES public.face_profiles(id) ON DELETE CASCADE,
    student_id          UUID NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
    angle_label         TEXT NOT NULL DEFAULT 'front',  -- front, left, right, expression
    embedding_encrypted BYTEA NOT NULL,                 -- Fernet-encrypted float32 vector JSON/bytes
    embedding_dim       INTEGER NOT NULL,
    quality_score       DOUBLE PRECISION,
    image_storage_path  TEXT,
    created_by          UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_face_embeddings_student ON public.face_embeddings(student_id);
CREATE INDEX IF NOT EXISTS idx_face_embeddings_profile ON public.face_embeddings(face_profile_id);

-- -----------------------------------------------------------------------------
-- 10. ATTENDANCE STAGES (4 configurable daily stages)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_stages (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stage_number    SMALLINT NOT NULL UNIQUE CHECK (stage_number BETWEEN 1 AND 4),
    name            TEXT NOT NULL,
    start_time      TIME NOT NULL,
    end_time        TIME NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 11. ATTENDANCE SESSIONS (one per class + section + date + stage)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_sessions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    class_id        UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
    section_id      UUID NOT NULL REFERENCES public.sections(id) ON DELETE RESTRICT,
    stage_id        UUID NOT NULL REFERENCES public.attendance_stages(id) ON DELETE RESTRICT,
    teacher_id      UUID NOT NULL REFERENCES public.teachers(id) ON DELETE RESTRICT,
    attendance_date DATE NOT NULL DEFAULT CURRENT_DATE,
    status          session_status NOT NULL DEFAULT 'in_progress',
    total_students  INTEGER NOT NULL DEFAULT 0,
    present_count   INTEGER NOT NULL DEFAULT 0,
    absent_count    INTEGER NOT NULL DEFAULT 0,
    late_count      INTEGER NOT NULL DEFAULT 0,
    excused_count   INTEGER NOT NULL DEFAULT 0,
    pending_count   INTEGER NOT NULL DEFAULT 0,
    started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at    TIMESTAMPTZ,
    notes           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (class_id, section_id, attendance_date, stage_id)
);

CREATE INDEX IF NOT EXISTS idx_sessions_date ON public.attendance_sessions(attendance_date);
CREATE INDEX IF NOT EXISTS idx_sessions_class_sec_date ON public.attendance_sessions(class_id, section_id, attendance_date);
CREATE INDEX IF NOT EXISTS idx_sessions_teacher ON public.attendance_sessions(teacher_id);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON public.attendance_sessions(status);

-- -----------------------------------------------------------------------------
-- 12. ATTENDANCE RECORDS (one per student + date + stage)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_records (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id          UUID NOT NULL REFERENCES public.attendance_sessions(id) ON DELETE CASCADE,
    student_id          UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
    class_id            UUID NOT NULL REFERENCES public.classes(id) ON DELETE RESTRICT,
    section_id          UUID NOT NULL REFERENCES public.sections(id) ON DELETE RESTRICT,
    stage_id            UUID NOT NULL REFERENCES public.attendance_stages(id) ON DELETE RESTRICT,
    attendance_date     DATE NOT NULL,
    status              attendance_status NOT NULL DEFAULT 'pending',
    verification_method verification_method NOT NULL DEFAULT 'manual',
    confidence_score    DOUBLE PRECISION,
    is_manually_modified BOOLEAN NOT NULL DEFAULT FALSE,
    marked_by           UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_by          UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    marked_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (student_id, attendance_date, stage_id)
);

CREATE INDEX IF NOT EXISTS idx_records_session ON public.attendance_records(session_id);
CREATE INDEX IF NOT EXISTS idx_records_student_date ON public.attendance_records(student_id, attendance_date);
CREATE INDEX IF NOT EXISTS idx_records_date_stage ON public.attendance_records(attendance_date, stage_id);
CREATE INDEX IF NOT EXISTS idx_records_class_sec_date ON public.attendance_records(class_id, section_id, attendance_date);
CREATE INDEX IF NOT EXISTS idx_records_status ON public.attendance_records(status);

-- -----------------------------------------------------------------------------
-- 13. ATTENDANCE CORRECTIONS (immutable audit trail for manual changes)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attendance_corrections (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    attendance_record_id UUID NOT NULL REFERENCES public.attendance_records(id) ON DELETE CASCADE,
    session_id          UUID NOT NULL REFERENCES public.attendance_sessions(id) ON DELETE CASCADE,
    student_id          UUID NOT NULL REFERENCES public.students(id) ON DELETE RESTRICT,
    teacher_id          UUID REFERENCES public.teachers(id) ON DELETE SET NULL,
    changed_by          UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    previous_status     attendance_status NOT NULL,
    new_status          attendance_status NOT NULL,
    reason              TEXT NOT NULL CHECK (char_length(trim(reason)) >= 3),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_corrections_record ON public.attendance_corrections(attendance_record_id);
CREATE INDEX IF NOT EXISTS idx_corrections_student ON public.attendance_corrections(student_id);
CREATE INDEX IF NOT EXISTS idx_corrections_created ON public.attendance_corrections(created_at DESC);

-- -----------------------------------------------------------------------------
-- 14. TEACHER ACTIVITY LOGS (real-time audit stream for Admin)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.teacher_activity_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    teacher_id      UUID REFERENCES public.teachers(id) ON DELETE SET NULL,
    actor_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    actor_name      TEXT,
    action          TEXT NOT NULL,
    student_id      UUID REFERENCES public.students(id) ON DELETE SET NULL,
    student_name    TEXT,
    class_id        UUID REFERENCES public.classes(id) ON DELETE SET NULL,
    section_id      UUID REFERENCES public.sections(id) ON DELETE SET NULL,
    previous_value  JSONB,
    new_value       JSONB,
    reason          TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_teacher ON public.teacher_activity_logs(teacher_id);
CREATE INDEX IF NOT EXISTS idx_activity_created ON public.teacher_activity_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_class_sec ON public.teacher_activity_logs(class_id, section_id);
CREATE INDEX IF NOT EXISTS idx_activity_action ON public.teacher_activity_logs(action);

-- -----------------------------------------------------------------------------
-- 15. NOTIFICATIONS (real-time alerts for Admin / Teachers)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_role  user_role NOT NULL DEFAULT 'admin',
    recipient_id    UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
    title           TEXT NOT NULL,
    message         TEXT NOT NULL,
    teacher_name    TEXT,
    action          TEXT,
    student_name    TEXT,
    class_name      TEXT,
    section_name    TEXT,
    metadata        JSONB,
    is_read         BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_role_read ON public.notifications(recipient_role, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON public.notifications(recipient_id, is_read);

-- -----------------------------------------------------------------------------
-- 16. SYSTEM SETTINGS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.system_settings (
    key             TEXT PRIMARY KEY,
    value           JSONB NOT NULL,
    description     TEXT,
    updated_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- UPDATED_AT TRIGGER FUNCTION
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'profiles', 'classes', 'sections', 'teachers', 'students',
        'student_credentials', 'face_profiles', 'attendance_stages',
        'attendance_sessions', 'attendance_records', 'system_settings'
    ] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
        EXECUTE format(
            'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
            tbl, tbl
        );
    END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- TRANSACTIONAL RPC: SUBMIT / COMPLETE ATTENDANCE SESSION
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_attendance_session(
    p_session_id UUID,
    p_actor_id UUID,
    p_records JSONB,
    p_mark_complete BOOLEAN DEFAULT TRUE,
    p_notes TEXT DEFAULT NULL
)
RETURNS public.attendance_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_session public.attendance_sessions;
    v_item JSONB;
    v_student_id UUID;
    v_status attendance_status;
    v_method verification_method;
    v_conf DOUBLE PRECISION;
    v_existing public.attendance_records;
    v_counts RECORD;
BEGIN
    SELECT * INTO v_session
    FROM public.attendance_sessions
    WHERE id = p_session_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Attendance session % not found', p_session_id;
    END IF;

    -- Upsert each provided record inside the transaction
    FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_records, '[]'::jsonb))
    LOOP
        v_student_id := (v_item->>'student_id')::UUID;
        v_status := (v_item->>'status')::attendance_status;
        v_method := COALESCE((v_item->>'verification_method')::verification_method, 'manual');
        v_conf := NULLIF(v_item->>'confidence_score', '')::DOUBLE PRECISION;

        SELECT * INTO v_existing
        FROM public.attendance_records
        WHERE student_id = v_student_id
          AND attendance_date = v_session.attendance_date
          AND stage_id = v_session.stage_id;

        IF FOUND THEN
            UPDATE public.attendance_records
            SET status = v_status,
                verification_method = v_method,
                confidence_score = COALESCE(v_conf, confidence_score),
                is_manually_modified = CASE WHEN v_status IS DISTINCT FROM v_existing.status AND v_method = 'manual' THEN TRUE ELSE is_manually_modified END,
                updated_by = p_actor_id,
                updated_at = NOW()
            WHERE id = v_existing.id;
        ELSE
            INSERT INTO public.attendance_records (
                session_id, student_id, class_id, section_id, stage_id,
                attendance_date, status, verification_method, confidence_score,
                is_manually_modified, marked_by, updated_by
            ) VALUES (
                v_session.id, v_student_id, v_session.class_id, v_session.section_id, v_session.stage_id,
                v_session.attendance_date, v_status, v_method, v_conf,
                FALSE, p_actor_id, p_actor_id
            );
        END IF;
    END LOOP;

    -- Recompute session summary counts
    SELECT
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE status = 'present') AS present_cnt,
        COUNT(*) FILTER (WHERE status = 'absent') AS absent_cnt,
        COUNT(*) FILTER (WHERE status = 'late') AS late_cnt,
        COUNT(*) FILTER (WHERE status = 'excused') AS excused_cnt,
        COUNT(*) FILTER (WHERE status = 'pending') AS pending_cnt
    INTO v_counts
    FROM public.attendance_records
    WHERE session_id = p_session_id;

    UPDATE public.attendance_sessions
    SET total_students = v_counts.total,
        present_count = v_counts.present_cnt,
        absent_count = v_counts.absent_cnt,
        late_count = v_counts.late_cnt,
        excused_count = v_counts.excused_cnt,
        pending_count = v_counts.pending_cnt,
        status = CASE WHEN p_mark_complete THEN 'completed'::session_status ELSE status END,
        completed_at = CASE WHEN p_mark_complete THEN NOW() ELSE completed_at END,
        notes = COALESCE(p_notes, notes),
        updated_at = NOW()
    WHERE id = p_session_id
    RETURNING * INTO v_session;

    RETURN v_session;
END;
$$;

-- -----------------------------------------------------------------------------
-- HELPER FUNCTIONS FOR RLS
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT role FROM public.profiles WHERE id = auth.uid() AND is_active = TRUE;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles
        WHERE id = auth.uid() AND role = 'admin' AND is_active = TRUE
    );
$$;

CREATE OR REPLACE FUNCTION public.current_teacher_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT id FROM public.teachers
    WHERE profile_id = auth.uid() AND is_active = TRUE;
$$;

CREATE OR REPLACE FUNCTION public.current_student_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT id FROM public.students
    WHERE profile_id = auth.uid() AND is_active = TRUE;
$$;

CREATE OR REPLACE FUNCTION public.teacher_assigned_to(p_class_id UUID, p_section_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.teacher_assignments ta
        JOIN public.teachers t ON t.id = ta.teacher_id
        WHERE t.profile_id = auth.uid()
          AND t.is_active = TRUE
          AND ta.class_id = p_class_id
          AND ta.section_id = p_section_id
    );
$$;

-- -----------------------------------------------------------------------------
-- ROW LEVEL SECURITY (RLS)
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.face_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.face_embeddings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

-- Profiles
CREATE POLICY profiles_select ON public.profiles FOR SELECT
    USING (public.is_admin() OR id = auth.uid());
CREATE POLICY profiles_admin_all ON public.profiles FOR ALL
    USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Classes & Sections
CREATE POLICY classes_select ON public.classes FOR SELECT
    USING (public.is_admin() OR public.current_user_role() IN ('teacher', 'student'));
CREATE POLICY classes_admin_write ON public.classes FOR ALL
    USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY sections_select ON public.sections FOR SELECT
    USING (public.is_admin() OR public.current_user_role() IN ('teacher', 'student'));
CREATE POLICY sections_admin_write ON public.sections FOR ALL
    USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Teachers
CREATE POLICY teachers_select ON public.teachers FOR SELECT
    USING (public.is_admin() OR profile_id = auth.uid());
CREATE POLICY teachers_admin_write ON public.teachers FOR ALL
    USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Teacher assignments
CREATE POLICY assignments_select ON public.teacher_assignments FOR SELECT
    USING (public.is_admin() OR teacher_id = public.current_teacher_id());
CREATE POLICY assignments_admin_write ON public.teacher_assignments FOR ALL
    USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Students
CREATE POLICY students_select ON public.students FOR SELECT
    USING (
        public.is_admin()
        OR profile_id = auth.uid()
        OR public.teacher_assigned_to(class_id, section_id)
    );
CREATE POLICY students_insert ON public.students FOR INSERT
    WITH CHECK (public.is_admin() OR public.teacher_assigned_to(class_id, section_id));
CREATE POLICY students_update ON public.students FOR UPDATE
    USING (public.is_admin() OR public.teacher_assigned_to(class_id, section_id))
    WITH CHECK (public.is_admin() OR public.teacher_assigned_to(class_id, section_id));
CREATE POLICY students_delete ON public.students FOR DELETE
    USING (public.is_admin());

-- Student credentials (never readable by other students)
CREATE POLICY student_creds_select ON public.student_credentials FOR SELECT
    USING (public.is_admin() OR profile_id = auth.uid());
CREATE POLICY student_creds_admin_write ON public.student_credentials FOR ALL
    USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Face profiles
CREATE POLICY face_profiles_select ON public.face_profiles FOR SELECT
    USING (
        public.is_admin()
        OR student_id = public.current_student_id()
        OR EXISTS (
            SELECT 1 FROM public.students s
            WHERE s.id = student_id AND public.teacher_assigned_to(s.class_id, s.section_id)
        )
    );
CREATE POLICY face_profiles_write ON public.face_profiles FOR ALL
    USING (
        public.is_admin()
        OR EXISTS (
            SELECT 1 FROM public.students s
            WHERE s.id = student_id AND public.teacher_assigned_to(s.class_id, s.section_id)
        )
    )
    WITH CHECK (
        public.is_admin()
        OR EXISTS (
            SELECT 1 FROM public.students s
            WHERE s.id = student_id AND public.teacher_assigned_to(s.class_id, s.section_id)
        )
    );

-- Face embeddings (admin & service role only; teachers access via FastAPI backend)
CREATE POLICY face_embeddings_admin_only ON public.face_embeddings FOR ALL
    USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Attendance stages (readable by all authenticated users, writable by admin)
CREATE POLICY stages_select ON public.attendance_stages FOR SELECT
    USING (auth.uid() IS NOT NULL);
CREATE POLICY stages_admin_write ON public.attendance_stages FOR ALL
    USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Attendance sessions
CREATE POLICY sessions_select ON public.attendance_sessions FOR SELECT
    USING (public.is_admin() OR public.teacher_assigned_to(class_id, section_id));
CREATE POLICY sessions_write ON public.attendance_sessions FOR ALL
    USING (public.is_admin() OR public.teacher_assigned_to(class_id, section_id))
    WITH CHECK (public.is_admin() OR public.teacher_assigned_to(class_id, section_id));

-- Attendance records
CREATE POLICY records_select ON public.attendance_records FOR SELECT
    USING (
        public.is_admin()
        OR student_id = public.current_student_id()
        OR public.teacher_assigned_to(class_id, section_id)
    );
CREATE POLICY records_write ON public.attendance_records FOR ALL
    USING (public.is_admin() OR public.teacher_assigned_to(class_id, section_id))
    WITH CHECK (public.is_admin() OR public.teacher_assigned_to(class_id, section_id));

-- Attendance corrections
CREATE POLICY corrections_select ON public.attendance_corrections FOR SELECT
    USING (
        public.is_admin()
        OR teacher_id = public.current_teacher_id()
    );
CREATE POLICY corrections_insert ON public.attendance_corrections FOR INSERT
    WITH CHECK (
        public.is_admin()
        OR teacher_id = public.current_teacher_id()
    );

-- Teacher activity logs
CREATE POLICY activity_logs_select ON public.teacher_activity_logs FOR SELECT
    USING (public.is_admin() OR teacher_id = public.current_teacher_id());
CREATE POLICY activity_logs_insert ON public.teacher_activity_logs FOR INSERT
    WITH CHECK (public.is_admin() OR teacher_id = public.current_teacher_id());

-- Notifications
CREATE POLICY notifications_select ON public.notifications FOR SELECT
    USING (
        (public.is_admin() AND recipient_role = 'admin')
        OR recipient_id = auth.uid()
    );
CREATE POLICY notifications_update ON public.notifications FOR UPDATE
    USING (
        (public.is_admin() AND recipient_role = 'admin')
        OR recipient_id = auth.uid()
    );

-- System settings
CREATE POLICY settings_select ON public.system_settings FOR SELECT
    USING (auth.uid() IS NOT NULL);
CREATE POLICY settings_admin_write ON public.system_settings FOR ALL
    USING (public.is_admin()) WITH CHECK (public.is_admin());

-- -----------------------------------------------------------------------------
-- STORAGE BUCKET (private bucket for student photographs)
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'student-photos',
    'student-photos',
    FALSE,
    5242880,
    ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

-- -----------------------------------------------------------------------------
-- REALTIME PUBLICATION
-- -----------------------------------------------------------------------------
ALTER PUBLICATION supabase_realtime ADD TABLE public.attendance_sessions;
ALTER PUBLICATION supabase_realtime ADD TABLE public.attendance_records;
ALTER PUBLICATION supabase_realtime ADD TABLE public.attendance_corrections;
ALTER PUBLICATION supabase_realtime ADD TABLE public.teacher_activity_logs;
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
ALTER PUBLICATION supabase_realtime ADD TABLE public.students;
ALTER PUBLICATION supabase_realtime ADD TABLE public.face_profiles;
