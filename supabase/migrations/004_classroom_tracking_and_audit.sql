-- =============================================================================
-- Smart Face Recognition College Attendance Management System
-- Migration 004: Classroom Recognition Metadata & Deletion Audit Logs
-- =============================================================================
-- Safe, additive migration. Preserves ALL existing data and face embeddings.
-- =============================================================================

-- 1. DELETION AUDIT LOGS (tracks who permanently deleted a record and when)
CREATE TABLE IF NOT EXISTS public.deletion_audit_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_profile_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    actor_name      TEXT,
    actor_role      TEXT,
    entity_type     TEXT NOT NULL,          -- teacher, student, department, class, section, subject, notification
    entity_id       UUID,
    entity_label    TEXT NOT NULL,
    deletion_mode   TEXT NOT NULL DEFAULT 'permanent', -- permanent | deactivated
    details         JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_deletion_audit_created ON public.deletion_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_deletion_audit_entity ON public.deletion_audit_logs(entity_type, entity_id);

-- 2. OPTIONAL TRACKING METADATA ON ATTENDANCE RECORDS
ALTER TABLE public.attendance_records
    ADD COLUMN IF NOT EXISTS track_votes INTEGER,
    ADD COLUMN IF NOT EXISTS last_detected_at TIMESTAMPTZ;

-- 3. RLS FOR DELETION AUDIT LOGS (Admin read-only; backend service role inserts)
ALTER TABLE public.deletion_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS deletion_audit_admin_select ON public.deletion_audit_logs;
CREATE POLICY deletion_audit_admin_select ON public.deletion_audit_logs FOR SELECT
    USING (public.is_admin());

-- 4. REALTIME
DO $$ BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.deletion_audit_logs;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
