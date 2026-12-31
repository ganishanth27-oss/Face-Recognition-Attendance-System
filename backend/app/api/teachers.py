from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.api.deps import assert_teacher_assigned, require_roles
from app.database.supabase_client import get_supabase_admin
from app.models.domain import UserRole
from app.schemas.attendance import (
    ManualCorrectionRequest,
    StartSessionRequest,
    SubmitAttendanceRequest,
)
from app.schemas.auth import UserProfile
from app.schemas.teacher import StudentCreate, StudentUpdate
from app.services.activity_service import log_activity, log_deletion_audit
from app.services.attendance_service import (
    apply_manual_correction,
    start_or_get_session,
    submit_session_records,
)
from app.services.auth_service import create_auth_user, login_id_to_synthetic_email
from app.core.config import get_settings
from app.services.face_service import get_signed_photo_url
from app.services.report_service import (
    generate_csv_bytes,
    generate_excel_bytes,
    generate_pdf_bytes,
)

router = APIRouter(
    prefix="/teachers",
    tags=["Teachers"],
    dependencies=[Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN]))],
)


def _get_teacher_assignments(teacher_id: str) -> list:
    db = get_supabase_admin()
    return (
        db.table("teacher_assignments")
        .select("id, class_id, section_id, is_class_teacher, classes(id, name), sections(id, name)")
        .eq("teacher_id", teacher_id)
        .execute()
        .data
        or []
    )


@router.get("/dashboard")
def teacher_dashboard(user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN]))):
    db = get_supabase_admin()
    today = date.today().isoformat()

    assignments = _get_teacher_assignments(user.teacher_id) if user.teacher_id else []
    class_sec_pairs = [(a["class_id"], a["section_id"]) for a in assignments]

    total_students = 0
    if class_sec_pairs:
        students_res = db.table("students").select("id, class_id, section_id, face_registered").eq("is_active", True).execute()
        assigned_students = [
            s for s in (students_res.data or []) if (s["class_id"], s["section_id"]) in class_sec_pairs
        ]
        total_students = len(assigned_students)
        face_registered_count = sum(1 for s in assigned_students if s.get("face_registered"))
    else:
        face_registered_count = 0

    sessions_today = []
    if user.teacher_id:
        sessions_today = (
            db.table("attendance_sessions")
            .select("*, classes(name), sections(name), attendance_stages(stage_number, name, start_time, end_time)")
            .eq("teacher_id", user.teacher_id)
            .eq("attendance_date", today)
            .order("started_at", desc=True)
            .execute()
            .data
            or []
        )

    recent_activities = []
    if user.teacher_id:
        recent_activities = (
            db.table("teacher_activity_logs")
            .select("*")
            .eq("teacher_id", user.teacher_id)
            .order("created_at", desc=True)
            .limit(10)
            .execute()
            .data
            or []
        )

    stages = db.table("attendance_stages").select("*").order("stage_number").execute().data or []

    return {
        "teacher_name": user.full_name,
        "assignments": assignments,
        "total_students": total_students,
        "face_registered_count": face_registered_count,
        "sessions_today": sessions_today,
        "recent_activities": recent_activities,
        "stages": stages,
        "date": today,
    }


@router.get("/assignments")
def list_my_assignments(user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN]))):
    if user.role == UserRole.ADMIN:
        db = get_supabase_admin()
        classes = db.table("classes").select("id, name, sections(id, name)").order("display_order").execute().data or []
        expanded = []
        for c in classes:
            for s in c.get("sections", []):
                expanded.append(
                    {
                        "class_id": c["id"],
                        "section_id": s["id"],
                        "classes": {"id": c["id"], "name": c["name"]},
                        "sections": {"id": s["id"], "name": s["name"]},
                    }
                )
        return {"assignments": expanded}
    return {"assignments": _get_teacher_assignments(user.teacher_id or "")}


@router.get("/students")
def list_my_students(
    class_id: Optional[str] = None,
    section_id: Optional[str] = None,
    search: Optional[str] = None,
    include_archived: bool = False,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    db = get_supabase_admin()
    if user.role == UserRole.TEACHER:
        assignments = _get_teacher_assignments(user.teacher_id or "")
        allowed_pairs = {(a["class_id"], a["section_id"]) for a in assignments}
        if not allowed_pairs:
            return {"students": []}
        if class_id and section_id and (class_id, section_id) not in allowed_pairs:
            raise HTTPException(status_code=403, detail="Not assigned to this class and section.")
    else:
        allowed_pairs = None

    query = db.table("students").select("*, classes(name), sections(name)").order("roll_number")
    if not include_archived:
        query = query.eq("is_active", True)
    if class_id:
        query = query.eq("class_id", class_id)
    if section_id:
        query = query.eq("section_id", section_id)
    students = query.execute().data or []

    if allowed_pairs is not None:
        students = [s for s in students if (s["class_id"], s["section_id"]) in allowed_pairs]

    if search:
        q = search.lower()
        students = [
            s
            for s in students
            if q in (s.get("full_name") or "").lower()
            or q in (s.get("roll_number") or "").lower()
            or q in (s.get("admission_number") or "").lower()
        ]

    for s in students:
        s["photo_url"] = get_signed_photo_url(s.get("photo_path"))
    return {"students": students}


@router.post("/students", status_code=status.HTTP_201_CREATED)
def add_student(
    req: StudentCreate,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    assert_teacher_assigned(user, req.class_id, req.section_id)
    db = get_supabase_admin()

    # Prevent duplicate roll number inside class & section
    dup_roll = (
        db.table("students")
        .select("id")
        .eq("class_id", req.class_id)
        .eq("section_id", req.section_id)
        .eq("roll_number", req.roll_number.strip())
        .limit(1)
        .execute()
    )
    if dup_roll.data:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Roll number '{req.roll_number}' already exists in this class and section.",
        )

    dup_adm = (
        db.table("students")
        .select("id")
        .eq("admission_number", req.admission_number.strip())
        .limit(1)
        .execute()
    )
    if dup_adm.data:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Admission number '{req.admission_number}' is already registered.",
        )

    login_id = req.login_id.strip().upper()
    dup_login = db.table("profiles").select("id").ilike("login_id", login_id).limit(1).execute()
    if dup_login.data:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Login ID '{login_id}' is already taken.",
        )

    synthetic_email = login_id_to_synthetic_email(login_id)
    profile_id = create_auth_user(
        email=synthetic_email,
        password=req.password,
        metadata={"role": "student", "full_name": req.full_name, "login_id": login_id},
    )

    try:
        db.table("profiles").insert(
            {
                "id": profile_id,
                "role": "student",
                "login_id": login_id,
                "full_name": req.full_name.strip(),
                "email": synthetic_email,
                "mobile": req.parent_mobile,
                "is_active": True,
            }
        ).execute()

        stu_res = (
            db.table("students")
            .insert(
                {
                    "profile_id": profile_id,
                    "full_name": req.full_name.strip(),
                    "roll_number": req.roll_number.strip(),
                    "admission_number": req.admission_number.strip(),
                    "class_id": req.class_id,
                    "section_id": req.section_id,
                    "gender": req.gender,
                    "date_of_birth": req.date_of_birth.isoformat() if req.date_of_birth else None,
                    "parent_name": req.parent_name.strip(),
                    "parent_mobile": req.parent_mobile.strip(),
                    "created_by": user.id,
                    "updated_by": user.id,
                }
            )
            .execute()
        )
        student = stu_res.data[0]

        db.table("student_credentials").insert(
            {
                "student_id": student["id"],
                "profile_id": profile_id,
                "login_id": login_id,
                "created_by": user.id,
            }
        ).execute()
    except Exception as exc:
        # Clean up any partial rows and Auth user so no incomplete student account remains
        try:
            db.table("profiles").delete().eq("id", profile_id).execute()
        except Exception:
            pass
        try:
            db.auth.admin.delete_user(profile_id)
        except Exception:
            pass
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    cls = db.table("classes").select("name").eq("id", req.class_id).limit(1).execute()
    sec = db.table("sections").select("name").eq("id", req.section_id).limit(1).execute()
    log_activity(
        action="register_student",
        actor_profile_id=user.id,
        actor_name=user.full_name,
        teacher_id=user.teacher_id,
        student_id=student["id"],
        student_name=student["full_name"],
        class_id=req.class_id,
        section_id=req.section_id,
        class_name=cls.data[0]["name"] if cls.data else None,
        section_name=sec.data[0]["name"] if sec.data else None,
        new_value={"roll_number": student["roll_number"], "admission_number": student["admission_number"]},
        notification_title="New Student Registered",
    )

    return {"student": student, "login_id": login_id}


@router.put("/students/{student_id}")
def update_student(
    student_id: str,
    req: StudentUpdate,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    db = get_supabase_admin()
    existing_res = db.table("students").select("*").eq("id", student_id).limit(1).execute()
    if not existing_res.data:
        raise HTTPException(status_code=404, detail="Student not found.")
    old = existing_res.data[0]
    assert_teacher_assigned(user, old["class_id"], old["section_id"])

    updates = req.model_dump(exclude_unset=True)
    if "date_of_birth" in updates and updates["date_of_birth"] is not None:
        updates["date_of_birth"] = updates["date_of_birth"].isoformat()
    updates["updated_by"] = user.id

    res = db.table("students").update(updates).eq("id", student_id).execute()
    updated = res.data[0]

    log_activity(
        action="update_student",
        actor_profile_id=user.id,
        actor_name=user.full_name,
        teacher_id=user.teacher_id,
        student_id=student_id,
        student_name=updated["full_name"],
        class_id=updated["class_id"],
        section_id=updated["section_id"],
        previous_value={k: old.get(k) for k in updates if k != "updated_by"},
        new_value={k: updated.get(k) for k in updates if k != "updated_by"},
        notification_title="Student Details Updated",
    )
    return {"student": updated}


@router.delete("/students/{student_id}")
def delete_or_deactivate_student(
    student_id: str,
    hard_delete: bool = False,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    db = get_supabase_admin()
    existing_res = db.table("students").select("*").eq("id", student_id).limit(1).execute()
    if not existing_res.data:
        raise HTTPException(status_code=404, detail="Student not found.")
    old = existing_res.data[0]
    assert_teacher_assigned(user, old["class_id"], old["section_id"])

    if hard_delete:
        rec_cnt = (
            db.table("attendance_records")
            .select("id", count="exact")
            .eq("student_id", student_id)
            .execute()
            .count
            or 0
        )
        if rec_cnt > 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Cannot permanently delete {old['full_name']} (Roll: {old['roll_number']}): "
                    f"{rec_cnt} historical attendance record(s) exist. Historical attendance records "
                    "are protected for academic and audit integrity."
                ),
            )

        # Collect student-specific face photo paths in Supabase Storage before DB deletion
        storage_paths: set[str] = set()
        if old.get("photo_path"):
            storage_paths.add(old["photo_path"])
        try:
            emb_rows = (
                db.table("face_embeddings")
                .select("image_storage_path")
                .eq("student_id", student_id)
                .execute()
                .data
                or []
            )
            for row in emb_rows:
                if row.get("image_storage_path"):
                    storage_paths.add(row["image_storage_path"])
        except Exception:
            pass

        bucket = get_settings().face_storage_bucket
        storage_removed = 0
        try:
            folder_items = db.storage.from_(bucket).list(student_id) or []
            for item in folder_items:
                name = item.get("name") if isinstance(item, dict) else getattr(item, "name", None)
                if name:
                    storage_paths.add(f"{student_id}/{name}")
        except Exception:
            pass
        if storage_paths:
            try:
                db.storage.from_(bucket).remove(sorted(storage_paths))
                storage_removed = len(storage_paths)
            except Exception:
                pass

        # Delete dependent records in FK-safe order
        db.table("face_embeddings").delete().eq("student_id", student_id).execute()
        db.table("face_profiles").delete().eq("student_id", student_id).execute()
        db.table("student_credentials").delete().eq("student_id", student_id).execute()
        del_res = db.table("students").delete().eq("id", student_id).execute()
        if not del_res.data:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Database did not confirm deletion of the student record.",
            )

        if old.get("profile_id"):
            try:
                db.table("profiles").delete().eq("id", old["profile_id"]).execute()
            except Exception:
                pass
            try:
                db.auth.admin.delete_user(old["profile_id"])
            except Exception:
                pass

        log_deletion_audit(
            actor_profile_id=user.id,
            actor_name=user.full_name,
            actor_role=user.role.value,
            entity_type="student",
            entity_id=student_id,
            entity_label=f"{old['full_name']} (Roll: {old['roll_number']}, Adm: {old['admission_number']})",
            deletion_mode="permanent",
            details={
                "class_id": old["class_id"],
                "section_id": old["section_id"],
                "storage_files_removed": storage_removed,
            },
        )
        return {
            "deleted": True,
            "student_id": student_id,
            "storage_files_removed": storage_removed,
            "message": f"Student '{old['full_name']}' (Roll: {old['roll_number']}) and associated face data permanently deleted.",
        }

    db.table("students").update({"is_active": False, "updated_by": user.id}).eq("id", student_id).execute()
    if old.get("profile_id"):
        db.table("profiles").update({"is_active": False}).eq("id", old["profile_id"]).execute()

    log_deletion_audit(
        actor_profile_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role.value,
        entity_type="student",
        entity_id=student_id,
        entity_label=f"{old['full_name']} (Roll: {old['roll_number']}, Adm: {old['admission_number']})",
        deletion_mode="archived",
        details={"class_id": old["class_id"], "section_id": old["section_id"], "biometrics_retained": True},
    )
    return {
        "archived": True,
        "student_id": student_id,
        "message": (
            f"Student '{old['full_name']}' has been archived and removed from the active roster. "
            "All attendance records, reports, audit logs, and biometric data are preserved for restoration."
        ),
    }


@router.post("/attendance/start")
def start_attendance(
    req: StartSessionRequest,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    assert_teacher_assigned(user, req.class_id, req.section_id)
    teacher_id = user.teacher_id
    if not teacher_id:
        db = get_supabase_admin()
        t_res = db.table("teachers").select("id").limit(1).execute()
        if not t_res.data:
            raise HTTPException(status_code=400, detail="No teacher record exists to own this attendance session.")
        teacher_id = t_res.data[0]["id"]

    return start_or_get_session(
        class_id=req.class_id,
        section_id=req.section_id,
        stage_id=req.stage_id,
        teacher_id=teacher_id,
        actor_profile_id=user.id,
        actor_name=user.full_name,
        attendance_date=req.attendance_date,
    )


@router.post("/attendance/submit")
def submit_attendance(
    req: SubmitAttendanceRequest,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    db = get_supabase_admin()
    ses = db.table("attendance_sessions").select("class_id, section_id, status").eq("id", req.session_id).limit(1).execute()
    if not ses.data:
        raise HTTPException(status_code=404, detail="Attendance session not found.")
    assert_teacher_assigned(user, ses.data[0]["class_id"], ses.data[0]["section_id"])
    if ses.data[0].get("status") in ("completed", "locked"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This attendance stage has already been submitted. Use Manual Attendance Correction (with a reason) to modify records.",
        )

    session = submit_session_records(
        session_id=req.session_id,
        records=req.records,
        actor_profile_id=user.id,
        actor_name=user.full_name,
        teacher_id=user.teacher_id,
        mark_complete=req.mark_complete,
        notes=req.notes,
    )
    return {"session": session}


@router.post("/attendance/correct")
def correct_attendance(
    req: ManualCorrectionRequest,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    db = get_supabase_admin()
    stu = db.table("students").select("class_id, section_id").eq("id", req.student_id).limit(1).execute()
    if not stu.data:
        raise HTTPException(status_code=404, detail="Student not found.")
    assert_teacher_assigned(user, stu.data[0]["class_id"], stu.data[0]["section_id"])

    return apply_manual_correction(
        req=req,
        actor_profile_id=user.id,
        actor_name=user.full_name,
        teacher_id=user.teacher_id,
    )


@router.get("/attendance/history")
def teacher_attendance_history(
    class_id: Optional[str] = None,
    section_id: Optional[str] = None,
    attendance_date: Optional[str] = None,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    db = get_supabase_admin()
    query = (
        db.table("attendance_sessions")
        .select("*, classes(name), sections(name), attendance_stages(stage_number, name, start_time, end_time)")
        .order("attendance_date", desc=True)
        .order("started_at", desc=True)
        .limit(100)
    )
    if user.role == UserRole.TEACHER and user.teacher_id:
        query = query.eq("teacher_id", user.teacher_id)
    if class_id:
        query = query.eq("class_id", class_id)
    if section_id:
        query = query.eq("section_id", section_id)
    if attendance_date:
        query = query.eq("attendance_date", attendance_date)
    return {"sessions": query.execute().data or []}


@router.get("/attendance/sessions/{session_id}")
def get_session_detail(
    session_id: str,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    db = get_supabase_admin()
    ses_res = (
        db.table("attendance_sessions")
        .select("*, classes(name), sections(name), attendance_stages(stage_number, name)")
        .eq("id", session_id)
        .limit(1)
        .execute()
    )
    if not ses_res.data:
        raise HTTPException(status_code=404, detail="Session not found.")
    session = ses_res.data[0]
    assert_teacher_assigned(user, session["class_id"], session["section_id"])

    records = (
        db.table("attendance_records")
        .select("*, students(full_name, roll_number, admission_number, face_registered)")
        .eq("session_id", session_id)
        .execute()
        .data
        or []
    )
    return {"session": session, "records": records}


# -----------------------------------------------------------------------------
# TEACHER ATTENDANCE EXPORT (Excel .xlsx, CSV .csv, PDF .pdf)
# -----------------------------------------------------------------------------
@router.get("/export")
def export_teacher_attendance(
    export_format: str = Query("xlsx", alias="format", pattern="^(xlsx|csv|pdf)$"),
    class_id: Optional[str] = None,
    section_id: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    status_filter: Optional[str] = Query(None, alias="status"),
    student_id: Optional[str] = None,
    user: UserProfile = Depends(require_roles([UserRole.TEACHER, UserRole.ADMIN])),
):
    db = get_supabase_admin()
    today = date.today()
    s_date = start_date or (today - timedelta(days=30)).isoformat()
    e_date = end_date or today.isoformat()

    # Enforce strict RBAC scoping for teachers
    allowed_pairs = None
    if user.role == UserRole.TEACHER:
        assignments = _get_teacher_assignments(user.teacher_id or "")
        allowed_pairs = {(a["class_id"], a["section_id"]) for a in assignments}
        if class_id and section_id and (class_id, section_id) not in allowed_pairs:
            raise HTTPException(status_code=403, detail="You are not authorized to export attendance for this course/section.")
        if not allowed_pairs:
            raise HTTPException(status_code=403, detail="No courses or sections are assigned to your faculty account.")

    q = (
        db.table("attendance_records")
        .select(
            "attendance_date, status, verification_method, confidence_score, is_manually_modified, "
            "class_id, section_id, student_id, "
            "students(full_name, roll_number), classes(name), sections(name), attendance_stages(name)"
        )
        .gte("attendance_date", s_date)
        .lte("attendance_date", e_date)
        .order("attendance_date", desc=True)
    )
    if class_id:
        q = q.eq("class_id", class_id)
    if section_id:
        q = q.eq("section_id", section_id)
    if student_id:
        q = q.eq("student_id", student_id)
    if status_filter:
        q = q.eq("status", status_filter)

    rows_raw = q.execute().data or []
    if allowed_pairs is not None:
        rows_raw = [r for r in rows_raw if (r.get("class_id"), r.get("section_id")) in allowed_pairs]

    # Build student-wise summary sheet
    by_student: dict = {}
    for r in rows_raw:
        sid = r.get("student_id")
        if not sid:
            continue
        stu = r.get("students") or {}
        entry = by_student.setdefault(
            sid,
            {
                "roll": stu.get("roll_number", ""),
                "name": stu.get("full_name", ""),
                "course": (r.get("classes") or {}).get("name", ""),
                "section": (r.get("sections") or {}).get("name", ""),
                "total": 0,
                "present": 0,
                "absent": 0,
                "late": 0,
                "excused": 0,
            },
        )
        st_val = r.get("status", "")
        if st_val in ("present", "late", "absent", "excused"):
            entry["total"] += 1
        if st_val in ("present", "late"):
            entry["present"] += 1
        if st_val == "late":
            entry["late"] += 1
        if st_val == "absent":
            entry["absent"] += 1
        if st_val == "excused":
            entry["excused"] += 1

    summary_headers = ["Register No", "Student Name", "Course/Sem", "Section", "Total Conducted", "Present", "Absent", "Late", "Attendance %"]
    summary_rows = []
    for e in sorted(by_student.values(), key=lambda x: str(x["roll"])):
        denom = e["present"] + e["absent"]
        pct = round((e["present"] / denom) * 100, 1) if denom > 0 else 0.0
        summary_rows.append([e["roll"], e["name"], e["course"], e["section"], e["total"], e["present"], e["absent"], e["late"], f"{pct}%"])

    detail_headers = ["Date", "Session", "Course/Sem", "Section", "Register No", "Student Name", "Status", "Method", "Modified"]
    detail_rows = [
        [
            r.get("attendance_date", ""),
            (r.get("attendance_stages") or {}).get("name", ""),
            (r.get("classes") or {}).get("name", ""),
            (r.get("sections") or {}).get("name", ""),
            (r.get("students") or {}).get("roll_number", ""),
            (r.get("students") or {}).get("full_name", ""),
            r.get("status", ""),
            r.get("verification_method", ""),
            "Yes" if r.get("is_manually_modified") else "No",
        ]
        for r in rows_raw
    ]

    if export_format == "csv":
        data = generate_csv_bytes(detail_headers, detail_rows)
        return Response(
            content=data,
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="faculty_attendance_{s_date}_{e_date}.csv"'},
        )
    if export_format == "xlsx":
        data = generate_excel_bytes(
            title="Smart Face Recognition College Attendance Report",
            metadata=[
                ("Faculty", user.full_name),
                ("Period", f"{s_date} to {e_date}"),
                ("Total Records", str(len(detail_rows))),
                ("Students Covered", str(len(summary_rows))),
            ],
            headers=detail_headers,
            rows=detail_rows,
            summary_headers=summary_headers,
            summary_rows=summary_rows,
        )
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="faculty_attendance_{s_date}_{e_date}.xlsx"'},
        )

    data = generate_pdf_bytes(
        title="College Attendance Report (Faculty Export)",
        subtitle=f"Faculty: {user.full_name} | Period: {s_date} to {e_date}",
        meta_lines=[f"Students: {len(summary_rows)} | Session Records: {len(detail_rows)}"],
        headers=summary_headers,
        rows=[[str(v) for v in r] for r in summary_rows] or [["—", "No records found", "", "", "0", "0", "0", "0", "0%"]],
    )
    return Response(
        content=data,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="faculty_attendance_{s_date}_{e_date}.pdf"'},
    )
