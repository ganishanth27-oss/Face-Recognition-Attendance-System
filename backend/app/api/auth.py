from fastapi import APIRouter, Depends, HTTPException, status

from app.api.deps import get_current_user
from app.database.supabase_client import get_supabase_admin, get_supabase_anon
from app.schemas.auth import LoginRequest, LoginResponse, MessageResponse, UserProfile
from app.services.auth_service import build_user_profile, resolve_auth_email

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/login", response_model=LoginResponse)
def login(req: LoginRequest):
    email = resolve_auth_email(req.login_id)
    anon = get_supabase_anon()
    try:
        res = anon.auth.sign_in_with_password({"email": email, "password": req.password})
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid login ID or password.",
        )

    if not res or not res.session or not res.user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid login ID or password.",
        )

    profile = build_user_profile(str(res.user.id))
    if req.expected_role and profile.role != req.expected_role:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"This account does not have access to the {req.expected_role.value} portal.",
        )

    return LoginResponse(
        access_token=res.session.access_token,
        refresh_token=res.session.refresh_token,
        expires_in=res.session.expires_in,
        user=profile,
    )


@router.post("/logout", response_model=MessageResponse)
def logout(user: UserProfile = Depends(get_current_user)):
    try:
        db = get_supabase_admin()
        db.auth.admin.sign_out(user.id)
    except Exception:
        pass
    return MessageResponse(message="Logged out successfully.")


@router.get("/me", response_model=UserProfile)
def me(user: UserProfile = Depends(get_current_user)):
    return user
