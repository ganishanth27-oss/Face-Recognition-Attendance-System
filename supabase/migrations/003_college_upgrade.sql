-- =============================================================================
-- Smart Face Recognition College Attendance Management System
-- Migration 003: Safe, Non-Destructive College Structure Upgrade
-- =============================================================================
-- Adds:
--   - departments
--   - academic_years
--   - subjects
-- Adds nullable FK columns on existing tables (zero destructive drops/renames).
-- Existing data, roles, RLS policies, and API contracts remain intact.
-- =============================================================================

-- 1. DEPARTMENTS
CREATE TABLE IF NOT EXISTS public.departments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            TEXT NOT NULL UNIQUE,
    code            TEXT NOT NULL UNIQUE,
    description     TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_departments_code ON public.departments(code);

-- 2. ACADEMIC YEARS
CREATE TABLE IF NOT EXISTS public.academic_years (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            TEXT NOT NULL UNIQUE,           -- e.g., 2026-2027
    start_date      DATE NOT NULL,
    end_date        DATE NOT NULL,
    is_current      BOOLEAN NOT NULL DEFAULT FALSE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. SUBJECTS
CREATE TABLE IF NOT EXISTS public.subjects (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name            TEXT NOT NULL,
    code            TEXT NOT NULL UNIQUE,
    department_id   UUID REFERENCES public.departments(id) ON DELETE SET NULL,
    class_id        UUID REFERENCES public.classes(id) ON DELETE SET NULL, -- Course / Semester
    credits         INTEGER NOT NULL DEFAULT 3 CHECK (credits BETWEEN 1 AND 10),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_by      UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subjects_dept ON public.subjects(department_id);
CREATE INDEX IF NOT EXISTS idx_subjects_class ON public.subjects(class_id);

-- 4. SAFE ADDITIVE COLUMNS ON EXISTING TABLES
ALTER TABLE public.classes
    ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL;

ALTER TABLE public.teachers
    ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL;

ALTER TABLE public.teacher_assignments
    ADD COLUMN IF NOT EXISTS subject_id UUID REFERENCES public.subjects(id) ON DELETE SET NULL;

ALTER TABLE public.students
    ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS academic_year_id UUID REFERENCES public.academic_years(id) ON DELETE SET NULL;

ALTER TABLE public.attendance_sessions
    ADD COLUMN IF NOT EXISTS subject_id UUID REFERENCES public.subjects(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS academic_year_id UUID REFERENCES public.academic_years(id) ON DELETE SET NULL;

ALTER TABLE public.attendance_records
    ADD COLUMN IF NOT EXISTS subject_id UUID REFERENCES public.subjects(id) ON DELETE SET NULL;

-- 5. UPDATED_AT TRIGGERS FOR NEW TABLES
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['departments', 'academic_years', 'subjects'] LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
        EXECUTE format(
            'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
            tbl, tbl
        );
    END LOOP;
END $$;

-- 6. RLS POLICIES FOR NEW TABLES
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS departments_select ON public.departments;
CREATE POLICY departments_select ON public.departments FOR SELECT
    USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS departments_admin_write ON public.departments;
CREATE POLICY departments_admin_write ON public.departments FOR ALL
    USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS academic_years_select ON public.academic_years;
CREATE POLICY academic_years_select ON public.academic_years FOR SELECT
    USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS academic_years_admin_write ON public.academic_years;
CREATE POLICY academic_years_admin_write ON public.academic_years FOR ALL
    USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS subjects_select ON public.subjects;
CREATE POLICY subjects_select ON public.subjects FOR SELECT
    USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS subjects_admin_write ON public.subjects;
CREATE POLICY subjects_admin_write ON public.subjects FOR ALL
    USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 7. REALTIME PUBLICATION (ignore if already added)
DO $$ BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.departments;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.subjects;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 8. DEFAULT COLLEGE SEED DATA
INSERT INTO public.departments (name, code, description)
VALUES
    ('Computer Science & Engineering', 'CSE', 'Department of Computer Science and Engineering'),
    ('Electronics & Communication', 'ECE', 'Department of Electronics and Communication Engineering'),
    ('Mechanical Engineering', 'ME', 'Department of Mechanical Engineering'),
    ('Civil Engineering', 'CE', 'Department of Civil Engineering'),
    ('Business Administration', 'MBA', 'Department of Management Studies')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.academic_years (name, start_date, end_date, is_current, is_active)
VALUES
    ('2026-2027', '2026-07-01', '2027-06-30', TRUE, TRUE)
ON CONFLICT (name) DO NOTHING;

-- Update institution label setting to College
INSERT INTO public.system_settings (key, value, description)
VALUES ('college_name', '"Smart College of Engineering & Technology"'::jsonb, 'Display name of the college')
ON CONFLICT (key) DO NOTHING;
