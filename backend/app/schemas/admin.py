from typing import List, Optional
from pydantic import BaseModel, EmailStr, Field, field_validator


def _empty_to_none(value):
    if isinstance(value, str) and value.strip() == "":
        return None
    return value


class DepartmentCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    code: str = Field(..., min_length=2, max_length=20)
    description: Optional[str] = None

    @field_validator("description", mode="before")
    @classmethod
    def normalize_opt(cls, v):
        return _empty_to_none(v)


class DepartmentUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=120)
    code: Optional[str] = Field(None, min_length=2, max_length=20)
    description: Optional[str] = None
    is_active: Optional[bool] = None

    @field_validator("description", mode="before")
    @classmethod
    def normalize_opt(cls, v):
        return _empty_to_none(v)


class SubjectCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    code: str = Field(..., min_length=2, max_length=30)
    department_id: Optional[str] = None
    class_id: Optional[str] = None
    credits: Optional[int] = Field(default=3, ge=1, le=10)

    @field_validator("department_id", "class_id", mode="before")
    @classmethod
    def normalize_opt(cls, v):
        return _empty_to_none(v)


class SubjectUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=120)
    code: Optional[str] = Field(None, min_length=2, max_length=30)
    department_id: Optional[str] = None
    class_id: Optional[str] = None
    credits: Optional[int] = Field(None, ge=1, le=10)
    is_active: Optional[bool] = None

    @field_validator("department_id", "class_id", mode="before")
    @classmethod
    def normalize_opt(cls, v):
        return _empty_to_none(v)


class ClassCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    display_order: int = 0
    description: Optional[str] = None
    department_id: Optional[str] = None

    @field_validator("description", "department_id", mode="before")
    @classmethod
    def normalize_opt(cls, v):
        return _empty_to_none(v)


class ClassUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=80)
    display_order: Optional[int] = None
    description: Optional[str] = None
    department_id: Optional[str] = None
    is_active: Optional[bool] = None

    @field_validator("description", "department_id", mode="before")
    @classmethod
    def normalize_opt(cls, v):
        return _empty_to_none(v)


class SectionCreate(BaseModel):
    class_id: str
    name: str = Field(..., min_length=1, max_length=20)
    capacity: Optional[int] = Field(None, ge=1, le=300)


class SectionUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=20)
    capacity: Optional[int] = Field(None, ge=1, le=300)
    is_active: Optional[bool] = None


class AssignmentInput(BaseModel):
    class_id: str
    section_id: str
    subject_id: Optional[str] = None
    is_class_teacher: bool = False

    @field_validator("subject_id", mode="before")
    @classmethod
    def normalize_opt(cls, v):
        return _empty_to_none(v)


class TeacherCreate(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    employee_id: str = Field(..., min_length=2, max_length=50)
    email: EmailStr
    mobile: Optional[str] = Field(None, max_length=20)
    login_id: Optional[str] = Field(None, min_length=3, max_length=80)
    password: str = Field(..., min_length=6, max_length=128)
    department: Optional[str] = None
    department_id: Optional[str] = None
    assignments: List[AssignmentInput] = Field(default_factory=list)

    @field_validator("mobile", "login_id", "department", "department_id", mode="before")
    @classmethod
    def normalize_opt(cls, v):
        return _empty_to_none(v)


class TeacherUpdate(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=120)
    employee_id: Optional[str] = Field(None, min_length=2, max_length=50)
    email: Optional[EmailStr] = None
    mobile: Optional[str] = Field(None, max_length=20)
    department: Optional[str] = None
    department_id: Optional[str] = None
    is_active: Optional[bool] = None

    @field_validator("mobile", "department", "department_id", mode="before")
    @classmethod
    def normalize_opt(cls, v):
        return _empty_to_none(v)


class TeacherPasswordReset(BaseModel):
    new_password: str = Field(..., min_length=6, max_length=128)


class TeacherAssignRequest(BaseModel):
    teacher_id: str
    assignments: List[AssignmentInput]


class AttendanceStageUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=80)
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    is_active: Optional[bool] = None


class SystemSettingUpdate(BaseModel):
    value: object
    description: Optional[str] = None
