from datetime import date
from typing import Optional
from pydantic import BaseModel, Field, field_validator


def _empty_to_none(value):
    if isinstance(value, str) and value.strip() == "":
        return None
    return value


class StudentCreate(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    roll_number: str = Field(..., min_length=1, max_length=30)
    admission_number: str = Field(..., min_length=2, max_length=50)
    class_id: str
    section_id: str
    gender: Optional[str] = Field(None, pattern="^(male|female|other)$")
    date_of_birth: Optional[date] = None
    parent_name: str = Field(..., min_length=2, max_length=120)
    parent_mobile: str = Field(..., min_length=6, max_length=20)
    login_id: str = Field(..., min_length=3, max_length=80)
    password: str = Field(..., min_length=6, max_length=128)

    @field_validator("gender", "date_of_birth", mode="before")
    @classmethod
    def normalize_opt(cls, v):
        return _empty_to_none(v)


class StudentUpdate(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=120)
    roll_number: Optional[str] = Field(None, min_length=1, max_length=30)
    admission_number: Optional[str] = Field(None, min_length=2, max_length=50)
    class_id: Optional[str] = None
    section_id: Optional[str] = None
    gender: Optional[str] = Field(None, pattern="^(male|female|other)$")
    date_of_birth: Optional[date] = None
    parent_name: Optional[str] = Field(None, min_length=2, max_length=120)
    parent_mobile: Optional[str] = Field(None, min_length=6, max_length=20)
    is_active: Optional[bool] = None

    @field_validator("gender", "date_of_birth", "class_id", "section_id", mode="before")
    @classmethod
    def normalize_opt(cls, v):
        return _empty_to_none(v)
