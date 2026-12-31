from typing import Iterable

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.database.supabase_client import get_supabase_admin
from app.models.domain import UserRole
from app.schemas.auth import UserProfile
from app.services.auth_service import build_user_profile

bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> UserProfile:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authorization bearer token.",
        )
    token = credentials.credentials
    db = get_supabase_admin()
    try:
        user_res = db.auth.get_user(token)
        if not user_res or not user_res.user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired session token.",
            )
        user_id = str(user_res.user.id)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session token.",
        )
    return build_user_profile(user_id)


def require_roles(allowed: Iterable[UserRole]):
    allowed_set = set(allowed)

    def _checker(user: UserProfile = Depends(get_current_user)) -> UserProfile:
        if user.role not in allowed_set:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied. Required role: {', '.join(r.value for r in allowed_set)}.",
            )
        return user

    return _checker


def assert_teacher_assigned(user: UserProfile, class_id: str, section_id: str) -> None:
    """Ensure a teacher can only access their assigned classes & sections."""
    if user.role == UserRole.ADMIN:
        return
    if user.role != UserRole.TEACHER or not user.teacher_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Teacher assignment not found.",
        )
    db = get_supabase_admin()
    res = (
        db.table("teacher_assignments")
        .select("id")
        .eq("teacher_id", user.teacher_id)
        .eq("class_id", class_id)
        .eq("section_id", section_id)
        .limit(1)
        .execute()
    )
    if not res.data:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not assigned to this class and section.",
        )
