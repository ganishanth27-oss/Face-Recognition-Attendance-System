from datetime import date
from typing import List, Optional

from fastapi import HTTPException, status

from app.database.supabase_client import get_supabase_admin
from app.models.domain import AttendanceStatus, VerificationMethod
from app.schemas.attendance import AttendanceRecordInput, ManualCorrectionRequest
from app.services.activity_service import log_activity


def start_or_get_session(
    class_id: str,
    section_id: str,
    stage_id: str,
    teacher_id: str,
    actor_profile_id: str,
    actor_name: str,
    attendance_date: Optional[date] = None,
) -> dict:
    db = get_supabase_admin()
    target_date = (attendance_date or date.today()).isoformat()

    # Check existing session
    existing = (
        db.table("attendance_sessions")
        .select("*")
        .eq("class_id", class_id)
        .eq("section_id", section_id)
        .eq("stage_id", stage_id)
        .eq("attendance_date", target_date)
        .limit(1)
        .execute()
    )

    students_res = (
        db.table("students")
        .select("id, full_name, roll_number, admission_number, photo_path, face_registered, is_active")
        .eq("class_id", class_id)
        .eq("section_id", section_id)
        .eq("is_active", True)
        .order("roll_number")
        .execute()
    )
    students = students_res.data or []

    if existing.data:
        session = existing.data[0]
    else:
        insert_res = (
            db.table("attendance_sessions")
            .insert(
                {
                    "class_id": class_id,
                    "section_id": section_id,
                    "stage_id": stage_id,
                    "teacher_id": teacher_id,
                    "attendance_date": target_date,
                    "status": "in_progress",
                    "total_students": len(students),
                    "pending_count": len(students),
                }
            )
            .execute()
        )
        session = insert_res.data[0]

        # Seed pending records for every student so no one is silently marked absent
        if students:
            seed_records = [
                {
                    "session_id": session["id"],
                    "student_id": s["id"],
                    "class_id": class_id,
                    "section_id": section_id,
                    "stage_id": stage_id,
                    "attendance_date": target_date,
                    "status": AttendanceStatus.PENDING.value,
                    "verification_method": VerificationMethod.MANUAL.value,
                    "marked_by": actor_profile_id,
                    "updated_by": actor_profile_id,
                }
                for s in students
            ]
            db.table("attendance_records").upsert(
                seed_records,
                on_conflict="student_id,attendance_date,stage_id",
            ).execute()

        # Fetch class & section labels for real-time activity log
        cls = db.table("classes").select("name").eq("id", class_id).limit(1).execute()
        sec = db.table("sections").select("name").eq("id", section_id).limit(1).execute()
        stg = db.table("attendance_stages").select("name").eq("id", stage_id).limit(1).execute()
        log_activity(
            action="start_attendance",
            actor_profile_id=actor_profile_id,
            actor_name=actor_name,
            teacher_id=teacher_id,
            class_id=class_id,
            section_id=section_id,
            class_name=cls.data[0]["name"] if cls.data else None,
            section_name=sec.data[0]["name"] if sec.data else None,
            new_value={
                "session_id": session["id"],
                "stage": stg.data[0]["name"] if stg.data else stage_id,
                "date": target_date,
            },
            notification_title="Attendance Started",
        )

    records_res = (
        db.table("attendance_records")
        .select("*")
        .eq("session_id", session["id"])
        .execute()
    )
    record_by_student = {r["student_id"]: r for r in (records_res.data or [])}

    roster = []
    for s in students:
        rec = record_by_student.get(s["id"])
        roster.append(
            {
                **s,
                "attendance_record_id": rec["id"] if rec else None,
                "status": rec["status"] if rec else AttendanceStatus.PENDING.value,
                "verification_method": rec["verification_method"] if rec else None,
                "confidence_score": rec["confidence_score"] if rec else None,
                "is_manually_modified": rec["is_manually_modified"] if rec else False,
                "marked_at": rec["marked_at"] if rec else None,
            }
        )

    return {"session": session, "roster": roster}


def submit_session_records(
    session_id: str,
    records: List[AttendanceRecordInput],
    actor_profile_id: str,
    actor_name: str,
    teacher_id: Optional[str],
    mark_complete: bool = True,
    notes: Optional[str] = None,
) -> dict:
    db = get_supabase_admin()
    payload = [
        {
            "student_id": r.student_id,
            "status": r.status.value,
            "verification_method": r.verification_method.value,
            "confidence_score": r.confidence_score,
        }
        for r in records
    ]

    rpc_res = db.rpc(
        "submit_attendance_session",
        {
            "p_session_id": session_id,
            "p_actor_id": actor_profile_id,
            "p_records": payload,
            "p_mark_complete": mark_complete,
            "p_notes": notes,
        },
    ).execute()

    updated_session = rpc_res.data[0] if isinstance(rpc_res.data, list) else rpc_res.data
    if not updated_session:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to commit attendance session.",
        )

    if mark_complete:
        cls = db.table("classes").select("name").eq("id", updated_session["class_id"]).limit(1).execute()
        sec = db.table("sections").select("name").eq("id", updated_session["section_id"]).limit(1).execute()
        log_activity(
            action="complete_attendance_stage",
            actor_profile_id=actor_profile_id,
            actor_name=actor_name,
            teacher_id=teacher_id,
            class_id=updated_session["class_id"],
            section_id=updated_session["section_id"],
            class_name=cls.data[0]["name"] if cls.data else None,
            section_name=sec.data[0]["name"] if sec.data else None,
            new_value={
                "session_id": session_id,
                "present": updated_session.get("present_count", 0),
                "absent": updated_session.get("absent_count", 0),
                "late": updated_session.get("late_count", 0),
                "excused": updated_session.get("excused_count", 0),
                "pending": updated_session.get("pending_count", 0),
            },
            notification_title="Attendance Stage Completed",
        )

    return updated_session


def apply_manual_correction(
    req: ManualCorrectionRequest,
    actor_profile_id: str,
    actor_name: str,
    teacher_id: Optional[str],
) -> dict:
    db = get_supabase_admin()

    # Locate existing record
    record = None
    if req.attendance_record_id:
        res = db.table("attendance_records").select("*").eq("id", req.attendance_record_id).limit(1).execute()
        if res.data:
            record = res.data[0]
    elif req.session_id:
        res = (
            db.table("attendance_records")
            .select("*")
            .eq("session_id", req.session_id)
            .eq("student_id", req.student_id)
            .limit(1)
            .execute()
        )
        if res.data:
            record = res.data[0]
    elif req.stage_id and req.attendance_date:
        res = (
            db.table("attendance_records")
            .select("*")
            .eq("student_id", req.student_id)
            .eq("stage_id", req.stage_id)
            .eq("attendance_date", req.attendance_date.isoformat())
            .limit(1)
            .execute()
        )
        if res.data:
            record = res.data[0]

    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Attendance record not found for manual correction.",
        )

    previous_status = record["status"]
    new_status = req.new_status.value

    # Update record
    updated_res = (
        db.table("attendance_records")
        .update(
            {
                "status": new_status,
                "verification_method": VerificationMethod.MANUAL.value,
                "is_manually_modified": True,
                "updated_by": actor_profile_id,
            }
        )
        .eq("id", record["id"])
        .execute()
    )
    updated_record = updated_res.data[0]

    # Insert immutable correction audit record
    correction_res = (
        db.table("attendance_corrections")
        .insert(
            {
                "attendance_record_id": record["id"],
                "session_id": record["session_id"],
                "student_id": record["student_id"],
                "teacher_id": teacher_id,
                "changed_by": actor_profile_id,
                "previous_status": previous_status,
                "new_status": new_status,
                "reason": req.reason.strip(),
            }
        )
        .execute()
    )

    # Recompute session counts via RPC without overwriting completion status
    db.rpc(
        "submit_attendance_session",
        {
            "p_session_id": record["session_id"],
            "p_actor_id": actor_profile_id,
            "p_records": [],
            "p_mark_complete": False,
            "p_notes": None,
        },
    ).execute()

    stu = db.table("students").select("full_name, class_id, section_id").eq("id", record["student_id"]).limit(1).execute()
    stu_name = stu.data[0]["full_name"] if stu.data else None
    cls_name = None
    sec_name = None
    if stu.data:
        c = db.table("classes").select("name").eq("id", stu.data[0]["class_id"]).limit(1).execute()
        s = db.table("sections").select("name").eq("id", stu.data[0]["section_id"]).limit(1).execute()
        cls_name = c.data[0]["name"] if c.data else None
        sec_name = s.data[0]["name"] if s.data else None

    log_activity(
        action="manual_attendance_correction",
        actor_profile_id=actor_profile_id,
        actor_name=actor_name,
        teacher_id=teacher_id,
        student_id=record["student_id"],
        student_name=stu_name,
        class_id=record["class_id"],
        section_id=record["section_id"],
        class_name=cls_name,
        section_name=sec_name,
        previous_value={"status": previous_status},
        new_value={"status": new_status},
        reason=req.reason.strip(),
        notification_title="Manual Attendance Correction",
    )

    return {
        "record": updated_record,
        "correction": correction_res.data[0] if correction_res.data else None,
    }
