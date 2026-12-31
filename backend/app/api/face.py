from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.api.deps import assert_teacher_assigned, require_roles
from app.database.supabase_client import get_supabase_admin
from app.face_recognition.classroom_session import (
    build_session_snapshot,
    get_classroom_session,
    process_classroom_frame,
    start_classroom_session,
    stop_classroom_session,
)
from app.models.domain import RecognitionState, UserRole
from app.schemas.auth import UserProfile
from app.schemas.face import DetectFaceRequest, RecognizeFaceRequest, RegisterFaceRequest
from app.services.activity_service import log_activity
from app.services.face_service import (
    get_detector,
    get_embedder,
    inspect_face_image,
    recognize_faces_in_class,
    register_student_face,
)

router = APIRouter(
    prefix="/face",
    tags=["Face Recognition"],
    dependencies=[Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN]))],
)


class ClassroomStartRequest(BaseModel):
    session_id: str
    class_id: str
    section_id: str
    subject_id: Optional[str] = None
    min_confirm_frames: int = Field(default=2, ge=1, le=5)


class ClassroomFrameRequest(BaseModel):
    session_id: str
    image_base64: str


@router.get("/model-info")
def model_info():
    emb = get_embedder()
    det = get_detector()
    return {
        "model_name": emb.model_name,
        "model_version": emb.model_version,
        "detector_name": det.detector_name,
        "is_fallback": emb.is_fallback,
        "note": (
            "No face recognition system can guarantee 100% accuracy in all conditions. "
            "Uncertain matches always require teacher verification."
        ),
    }


@router.post("/detect")
def detect_face(req: DetectFaceRequest):
    try:
        return inspect_face_image(req.image_base64)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/register")
def register_face(
    req: RegisterFaceRequest,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    db = get_supabase_admin()
    stu_res = db.table("students").select("*").eq("id", req.student_id).limit(1).execute()
    if not stu_res.data:
        raise HTTPException(status_code=404, detail="Student not found.")
    student = stu_res.data[0]
    assert_teacher_assigned(user, student["class_id"], student["section_id"])

    result = register_student_face(
        student_id=req.student_id,
        samples=req.samples,
        actor_profile_id=user.id,
        replace_existing=req.replace_existing,
    )

    cls = db.table("classes").select("name").eq("id", student["class_id"]).limit(1).execute()
    sec = db.table("sections").select("name").eq("id", student["section_id"]).limit(1).execute()
    log_activity(
        action="update_face_registration" if req.replace_existing else "register_face",
        actor_profile_id=user.id,
        actor_name=user.full_name,
        teacher_id=user.teacher_id,
        student_id=student["id"],
        student_name=student["full_name"],
        class_id=student["class_id"],
        section_id=student["section_id"],
        class_name=cls.data[0]["name"] if cls.data else None,
        section_name=sec.data[0]["name"] if sec.data else None,
        new_value={
            "registered_count": result["registered_count"],
            "model_name": result["model_name"],
            "replace_existing": req.replace_existing,
        },
        notification_title="Face Profile Updated" if req.replace_existing else "Face Registered",
    )
    return result


@router.post("/recognize")
def recognize_face(
    req: RecognizeFaceRequest,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    assert_teacher_assigned(user, req.class_id, req.section_id)
    result = recognize_faces_in_class(
        class_id=req.class_id,
        section_id=req.section_id,
        images_base64=req.images_base64,
    )

    if (
        req.auto_mark
        and req.session_id
        and result.get("state") == RecognitionState.RECOGNIZED.value
        and result.get("matched_student")
    ):
        db = get_supabase_admin()
        ses_res = db.table("attendance_sessions").select("status").eq("id", req.session_id).limit(1).execute()
        if ses_res.data and ses_res.data[0].get("status") in ("completed", "locked"):
            result["session_completed"] = True
            return result
        sid = result["matched_student"]["id"]
        existing = (
            db.table("attendance_records")
            .select("id, status")
            .eq("session_id", req.session_id)
            .eq("student_id", sid)
            .limit(1)
            .execute()
        )
        if existing.data:
            if existing.data[0]["status"] == "pending":
                db.table("attendance_records").update(
                    {
                        "status": "present",
                        "verification_method": "face_auto",
                        "confidence_score": result["confidence"],
                        "updated_by": user.id,
                    }
                ).eq("id", existing.data[0]["id"]).execute()
                result["marked_status"] = "present"
            else:
                result["duplicate_prevented"] = True
                result["marked_status"] = existing.data[0]["status"]

    return result


# -----------------------------------------------------------------------------
# WHOLE-CLASS AUTOMATIC MULTI-FACE RECOGNITION (ByteTrack-style tracking)
# -----------------------------------------------------------------------------
@router.post("/classroom/start")
def classroom_start(
    req: ClassroomStartRequest,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    assert_teacher_assigned(user, req.class_id, req.section_id)
    db = get_supabase_admin()
    ses = (
        db.table("attendance_sessions")
        .select("id, status, class_id, section_id")
        .eq("id", req.session_id)
        .limit(1)
        .execute()
    )
    if not ses.data:
        raise HTTPException(status_code=404, detail="Attendance session not found.")
    if ses.data[0]["status"] in ("completed", "locked"):
        raise HTTPException(status_code=409, detail="This attendance session is already completed and locked.")
    return start_classroom_session(
        session_id=req.session_id,
        class_id=req.class_id,
        section_id=req.section_id,
        teacher_profile_id=user.id,
        subject_id=req.subject_id,
        min_confirm_frames=req.min_confirm_frames,
    )


@router.post("/classroom/process-frame")
def classroom_process_frame(
    req: ClassroomFrameRequest,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    cs = get_classroom_session(req.session_id)
    if not cs:
        raise HTTPException(
            status_code=404,
            detail="Classroom recognition session not found. Click Start Class Attendance first.",
        )
    assert_teacher_assigned(user, cs.class_id, cs.section_id)
    try:
        return process_classroom_frame(req.session_id, req.image_base64)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/classroom/{session_id}/status")
def classroom_status(
    session_id: str,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    cs = get_classroom_session(session_id)
    if not cs:
        raise HTTPException(status_code=404, detail="Classroom recognition session not found.")
    assert_teacher_assigned(user, cs.class_id, cs.section_id)
    return build_session_snapshot(cs)


@router.post("/classroom/{session_id}/stop")
def classroom_stop(
    session_id: str,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    cs = get_classroom_session(session_id)
    if not cs:
        raise HTTPException(status_code=404, detail="Classroom recognition session not found.")
    assert_teacher_assigned(user, cs.class_id, cs.section_id)
    snap = stop_classroom_session(session_id)
    if not snap:
        raise HTTPException(status_code=404, detail="Classroom recognition session not found.")
    return snap
