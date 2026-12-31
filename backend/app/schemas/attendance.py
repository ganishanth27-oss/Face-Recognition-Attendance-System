from datetime import date
from typing import List, Optional
from pydantic import BaseModel, Field

from app.models.domain import AttendanceStatus, VerificationMethod


class StartSessionRequest(BaseModel):
    class_id: str
    section_id: str
    stage_id: str
    attendance_date: Optional[date] = None


class AttendanceRecordInput(BaseModel):
    student_id: str
    status: AttendanceStatus
    verification_method: VerificationMethod = VerificationMethod.MANUAL
    confidence_score: Optional[float] = Field(None, ge=0.0, le=1.0)


class SubmitAttendanceRequest(BaseModel):
    session_id: str
    records: List[AttendanceRecordInput]
    mark_complete: bool = True
    notes: Optional[str] = None


class ManualCorrectionRequest(BaseModel):
    student_id: str
    session_id: Optional[str] = None
    attendance_record_id: Optional[str] = None
    class_id: Optional[str] = None
    section_id: Optional[str] = None
    stage_id: Optional[str] = None
    attendance_date: Optional[date] = None
    new_status: AttendanceStatus
    reason: str = Field(..., min_length=3, max_length=500)
