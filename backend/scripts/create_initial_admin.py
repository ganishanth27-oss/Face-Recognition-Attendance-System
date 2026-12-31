"""
Secure, idempotent Initial Admin Account Setup Script.

Usage (interactive — no passwords hardcoded or passed on command line):
    cd backend
    python scripts/create_initial_admin.py

Or non-interactive via environment variables:
    $env:INITIAL_ADMIN_EMAIL="admin@school.edu"
    $env:INITIAL_ADMIN_LOGIN_ID="ADMIN01"
    $env:INITIAL_ADMIN_NAME="School Administrator"
    $env:INITIAL_ADMIN_PASSWORD="<strong-password>"
    python scripts/create_initial_admin.py
"""
import getpass
import os
import sys
from pathlib import Path

# Allow running from repo root or backend/
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.database.supabase_client import get_supabase_admin  # noqa: E402


def main() -> int:
    db = get_supabase_admin()

    # 1. Prevent duplicate initial admin profiles
    existing_admins = (
        db.table("profiles")
        .select("id, login_id, full_name, email, is_active")
        .eq("role", "admin")
        .execute()
        .data
        or []
    )
    if existing_admins:
        print("An admin profile already exists in public.profiles — no duplicate created:")
        for a in existing_admins:
            print(f"  - id={a['id']} | login_id={a['login_id']} | email={a['email']} | active={a['is_active']}")
        return 0

    # 2. Gather credentials without hardcoding any password
    email = (os.getenv("INITIAL_ADMIN_EMAIL") or input("Admin email: ")).strip().lower()
    login_id = (os.getenv("INITIAL_ADMIN_LOGIN_ID") or input("Admin Login ID [ADMIN01]: ") or "ADMIN01").strip().upper()
    full_name = (os.getenv("INITIAL_ADMIN_NAME") or input("Admin Full Name [School Administrator]: ") or "School Administrator").strip()
    password = os.getenv("INITIAL_ADMIN_PASSWORD") or getpass.getpass("Admin Password (min 8 chars): ")

    if not email or "@" not in email:
        print("ERROR: A valid email address is required.", file=sys.stderr)
        return 1
    if len(password) < 8:
        print("ERROR: Password must be at least 8 characters long.", file=sys.stderr)
        return 1

    # 3. Ensure login_id isn't already taken
    dup_login = db.table("profiles").select("id").ilike("login_id", login_id).limit(1).execute()
    if dup_login.data:
        print(f"ERROR: Login ID '{login_id}' already exists in public.profiles.", file=sys.stderr)
        return 1

    # 4. Create Supabase Auth user (confirmed)
    auth_res = db.auth.admin.create_user(
        {
            "email": email,
            "password": password,
            "email_confirm": True,
            "user_metadata": {
                "role": "admin",
                "full_name": full_name,
                "login_id": login_id,
            },
        }
    )
    if not auth_res or not auth_res.user:
        print("ERROR: Failed to create user in Supabase Auth.", file=sys.stderr)
        return 1

    auth_uid = str(auth_res.user.id)

    # 5. Link Auth UUID into public.profiles with role='admin'
    try:
        db.table("profiles").insert(
            {
                "id": auth_uid,
                "role": "admin",
                "login_id": login_id,
                "full_name": full_name,
                "email": email,
                "is_active": True,
            }
        ).execute()
    except Exception as exc:
        # Roll back Auth user so we don't leave an orphan auth record
        try:
            db.auth.admin.delete_user(auth_uid)
        except Exception:
            pass
        print(f"ERROR: Failed to insert public.profiles row ({exc}). Rolled back Auth user.", file=sys.stderr)
        return 1

    print("Initial admin account created successfully!")
    print(f"  Auth UUID : {auth_uid}")
    print(f"  Role      : admin")
    print(f"  Login ID  : {login_id}")
    print(f"  Email     : {email}")
    print("You can now sign in at /admin/login using your Login ID or Email and password.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
