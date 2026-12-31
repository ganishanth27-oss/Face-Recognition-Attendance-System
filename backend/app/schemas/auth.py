from typing import Optional
from pydantic import BaseModel, Field

from app.models.domain import UserRole


class LoginRequest(BaseModel):
    login_id: str = Field(..., min_length=2, max_length=120)
    password: str = Field(..., min_length=4, max_length=128)
    expected_role: Optional[UserRole] = None


class UserProfile(BaseModel):
    id: str
    role: UserRole
    login_id: str
    full_name: str
    email: Optional[str] = None
    mobile: Optional[str] = None
    avatar_url: Optional[str] = None
    is_active: bool = True
    teacher_id: Optional[str] = None
    student_id: Optional[str] = None


class LoginResponse(BaseModel):
    access_token: str
    refresh_token: Optional[str] = None
    token_type: str = "bearer"
    expires_in: Optional[int] = None
    user: UserProfile


class MessageResponse(BaseModel):
    message: str
    data: Optional[dict] = None
