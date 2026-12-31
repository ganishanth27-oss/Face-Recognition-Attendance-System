-- =============================================================================
-- Initial Admin Account Setup SQL Template (NO hardcoded passwords)
-- =============================================================================
-- Step 1: Create the Admin user in Supabase Dashboard:
--         Authentication -> Users -> Add User -> Create new user
--         (Enable "Auto Confirm User" and set a strong password.)
--
-- Step 2: Copy the generated User UUID from Authentication -> Users and run
--         this idempotent SQL snippet in the SQL Editor (replace placeholders):
-- =============================================================================

INSERT INTO public.profiles (id, role, login_id, full_name, email, is_active)
SELECT
    '<AUTH_USER_UUID>'::uuid,
    'admin'::user_role,
    'ADMIN01',
    'School Administrator',
    'admin@school.edu',
    TRUE
WHERE NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE role = 'admin'
       OR id = '<AUTH_USER_UUID>'::uuid
       OR login_id = 'ADMIN01'
);
