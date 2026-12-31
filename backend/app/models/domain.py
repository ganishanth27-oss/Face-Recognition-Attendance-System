from enum import Enum


class UserRole(str, Enum):
    ADMIN = "admin"
    TEACHER = "teacher"
    STUDENT = "student"


class AttendanceStatus(str, Enum):
    PRESENT = "present"
    ABSENT = "absent"
    LATE = "late"
    EXCUSED = "excused"
    PENDING = "pending"


class VerificationMethod(str, Enum):
    FACE_AUTO = "face_auto"
    FACE_CONFIRMED = "face_confirmed"
    MANUAL = "manual"


class SessionStatus(str, Enum):
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    LOCKED = "locked"


class RecognitionState(str, Enum):
    RECOGNIZED = "recognized"
    NEEDS_VERIFICATION = "needs_verification"
    NOT_RECOGNIZED = "not_recognized"
