from fastapi import APIRouter, Depends, HTTPException

from app.api.deps import assert_teacher_assigned, require_roles
from app.database.supabase_client import get_supabase_admin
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

    # Optionally mark attendance ONLY when state is RECOGNIZED (high confidence) and session_id given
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
