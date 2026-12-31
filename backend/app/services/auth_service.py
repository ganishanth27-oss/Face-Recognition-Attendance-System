import re
from typing import Optional

from fastapi import HTTPException, status

from app.core.config import get_settings
from app.database.supabase_client import get_supabase_admin
from app.models.domain import UserRole
from app.schemas.auth import UserProfile


def login_id_to_synthetic_email(login_id: str) -> str:
    settings = get_settings()
    clean = re.sub(r"[^a-zA-Z0-9._-]", "", login_id.strip().lower())
    return f"{clean}@{settings.auth_synthetic_email_domain}"


def resolve_auth_email(login_id: str) -> str:
    """Resolve a user login_id (or email) to the auth email registered in Supabase Auth."""
    identifier = login_id.strip()
    if "@" in identifier:
        return identifier.lower()

    db = get_supabase_admin()
    res = (
        db.table("profiles")
        .select("email, login_id")
        .ilike("login_id", identifier)
        .limit(1)
        .execute()
    )
    if res.data:
        email = res.data[0].get("email")
        if email:
            return email.lower()
    return login_id_to_synthetic_email(identifier)


def build_user_profile(user_id: str) -> UserProfile:
    db = get_supabase_admin()
    res = db.table("profiles").select("*").eq("id", user_id).limit(1).execute()
    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User profile not found in database.",
        )
    p = res.data[0]
    if not p.get("is_active", True):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated. Contact the administrator.",
        )

    role = UserRole(p["role"])
    teacher_id: Optional[str] = None
    student_id: Optional[str] = None

    if role == UserRole.TEACHER:
        t_res = db.table("teachers").select("id").eq("profile_id", user_id).limit(1).execute()
        if t_res.data:
            teacher_id = t_res.data[0]["id"]
    elif role == UserRole.STUDENT:
        s_res = db.table("students").select("id").eq("profile_id", user_id).limit(1).execute()
        if s_res.data:
            student_id = s_res.data[0]["id"]

    return UserProfile(
        id=p["id"],
        role=role,
        login_id=p["login_id"],
        full_name=p["full_name"],
        email=p.get("email"),
        mobile=p.get("mobile"),
        avatar_url=p.get("avatar_url"),
        is_active=p.get("is_active", True),
        teacher_id=teacher_id,
        student_id=student_id,
    )


def create_auth_user(email: str, password: str, metadata: dict) -> str:
    """Create a confirmed Supabase Auth user using the service role admin API."""
    db = get_supabase_admin()
    res = db.auth.admin.create_user(
        {
            "email": email.lower(),
            "password": password,
            "email_confirm": True,
            "user_metadata": metadata,
        }
    )
    if not res or not res.user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to create authentication account.",
        )
    return str(res.user.id)


def reset_auth_user_password(profile_id: str, new_password: str) -> None:
    db = get_supabase_admin()
    db.auth.admin.update_user_by_id(profile_id, {"password": new_password})
