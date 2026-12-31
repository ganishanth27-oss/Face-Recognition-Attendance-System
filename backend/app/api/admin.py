from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.api.deps import require_roles
from app.database.supabase_client import get_supabase_admin
from app.models.domain import UserRole
from app.schemas.admin import (
    AttendanceStageUpdate,
    ClassCreate,
    ClassUpdate,
    DepartmentCreate,
    DepartmentUpdate,
    SectionCreate,
    SectionUpdate,
    SubjectCreate,
    SubjectUpdate,
    SystemSettingUpdate,
    TeacherAssignRequest,
    TeacherCreate,
    TeacherPasswordReset,
    TeacherUpdate,
)
from app.schemas.auth import UserProfile
from app.schemas.teacher import StudentUpdate
from app.services.activity_service import log_activity, log_deletion_audit
from app.services.auth_service import create_auth_user, reset_auth_user_password
from app.services.face_service import get_signed_photo_url
from app.services.report_service import generate_csv_bytes, generate_pdf_bytes

router = APIRouter(
    prefix="/admin",
    tags=["Admin"],
    dependencies=[Depends(require_roles([UserRole.ADMIN]))],
)


def _is_missing_table_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return "pgrst205" in msg or "could not find the table" in msg or "does not exist" in msg


# -----------------------------------------------------------------------------
# DASHBOARD OVERVIEW
# -----------------------------------------------------------------------------
@router.get("/dashboard")
def admin_dashboard():
    db = get_supabase_admin()
    today = date.today().isoformat()

    total_students = (
        db.table("students").select("id", count="exact").eq("is_active", True).execute().count or 0
    )
    total_teachers = (
        db.table("teachers").select("id", count="exact").eq("is_active", True).execute().count or 0
    )
    total_classes = (
        db.table("classes").select("id", count="exact").eq("is_active", True).execute().count or 0
    )

    today_records_res = (
        db.table("attendance_records")
        .select("status")
        .eq("attendance_date", today)
        .execute()
    )
    today_records = today_records_res.data or []
    present_today = sum(1 for r in today_records if r["status"] in ("present", "late"))
    absent_today = sum(1 for r in today_records if r["status"] == "absent")
    total_marked = present_today + absent_today
    pct = round((present_today / total_marked) * 100, 1) if total_marked > 0 else 0.0

    pending_sessions = (
        db.table("attendance_sessions")
        .select("id", count="exact")
        .eq("attendance_date", today)
        .eq("status", "in_progress")
        .execute()
        .count
        or 0
    )

    recent_activities = (
        db.table("teacher_activity_logs")
        .select("*")
        .order("created_at", desc=True)
        .limit(12)
        .execute()
        .data
        or []
    )

    unread_notifications = (
        db.table("notifications")
        .select("id", count="exact")
        .eq("recipient_role", "admin")
        .eq("is_read", False)
        .execute()
        .count
        or 0
    )

    total_departments = 0
    total_subjects = 0
    try:
        total_departments = (
            db.table("departments").select("id", count="exact").eq("is_active", True).execute().count or 0
        )
    except Exception:
        pass
    try:
        total_subjects = (
            db.table("subjects").select("id", count="exact").eq("is_active", True).execute().count or 0
        )
    except Exception:
        pass

    return {
        "stats": {
            "total_students": total_students,
            "total_teachers": total_teachers,
            "total_classes": total_classes,
            "total_departments": total_departments,
            "total_subjects": total_subjects,
            "present_today": present_today,
            "absent_today": absent_today,
            "attendance_percentage": pct,
            "pending_sessions": pending_sessions,
            "unread_notifications": unread_notifications,
        },
        "recent_activities": recent_activities,
        "date": today,
    }


# -----------------------------------------------------------------------------
# DEPARTMENTS (College Upgrade)
# -----------------------------------------------------------------------------
@router.get("/departments")
def list_departments():
    db = get_supabase_admin()
    try:
        rows = db.table("departments").select("*").order("name").execute().data or []
        return {"departments": rows, "migration_required": False}
    except Exception as exc:
        if _is_missing_table_error(exc):
            return {"departments": [], "migration_required": True}
        raise


@router.post("/departments", status_code=status.HTTP_201_CREATED)
def create_department(
    req: DepartmentCreate,
    admin: UserProfile = Depends(require_roles([UserRole.ADMIN])),
):
    db = get_supabase_admin()
    try:
        res = (
            db.table("departments")
            .insert(
                {
                    "name": req.name.strip(),
                    "code": req.code.strip().upper(),
                    "description": req.description,
                    "created_by": admin.id,
                }
            )
            .execute()
        )
        return {"department": res.data[0]}
    except Exception as exc:
        if _is_missing_table_error(exc):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Run supabase/migrations/003_college_upgrade.sql in Supabase SQL Editor first to enable Departments.",
            )
        if "duplicate" in str(exc).lower() or "23505" in str(exc):
            raise HTTPException(status_code=409, detail="Department name or code already exists.")
        raise HTTPException(status_code=400, detail=str(exc))


@router.put("/departments/{department_id}")
def update_department(department_id: str, req: DepartmentUpdate):
    db = get_supabase_admin()
    updates = req.model_dump(exclude_unset=True)
    if "code" in updates and updates["code"]:
        updates["code"] = updates["code"].strip().upper()
    res = db.table("departments").update(updates).eq("id", department_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Department not found.")
    return {"department": res.data[0]}


@router.delete("/departments/{department_id}")
def delete_department(department_id: str, hard_delete: bool = False):
    db = get_supabase_admin()
    existing = db.table("departments").select("*").eq("id", department_id).limit(1).execute()
    if not existing.data:
        raise HTTPException(status_code=404, detail="Department not found.")

    if hard_delete:
        # Check dependencies safely
        try:
            subj_cnt = db.table("subjects").select("id", count="exact").eq("department_id", department_id).execute().count or 0
            if subj_cnt > 0:
                raise HTTPException(
                    status_code=409,
                    detail=f"Cannot permanently delete department: {subj_cnt} subject(s) are linked. Deactivate it or remove linked subjects first.",
                )
        except HTTPException:
            raise
        except Exception:
            pass
        db.table("departments").delete().eq("id", department_id).execute()
        return {"message": "Department deleted permanently."}

    db.table("departments").update({"is_active": False}).eq("id", department_id).execute()
    return {"message": "Department deactivated safely."}


# -----------------------------------------------------------------------------
# SUBJECTS (College Upgrade)
# -----------------------------------------------------------------------------
@router.get("/subjects")
def list_subjects(department_id: Optional[str] = None, class_id: Optional[str] = None):
    db = get_supabase_admin()
    try:
        q = db.table("subjects").select("*, departments(name, code), classes(name)").order("code")
        if department_id:
            q = q.eq("department_id", department_id)
        if class_id:
            q = q.eq("class_id", class_id)
        return {"subjects": q.execute().data or [], "migration_required": False}
    except Exception as exc:
        if _is_missing_table_error(exc):
            return {"subjects": [], "migration_required": True}
        raise


@router.post("/subjects", status_code=status.HTTP_201_CREATED)
def create_subject(
    req: SubjectCreate,
    admin: UserProfile = Depends(require_roles([UserRole.ADMIN])),
):
    db = get_supabase_admin()
    try:
        res = (
            db.table("subjects")
            .insert(
                {
                    "name": req.name.strip(),
                    "code": req.code.strip().upper(),
                    "department_id": req.department_id,
                    "class_id": req.class_id,
                    "credits": req.credits or 3,
                    "created_by": admin.id,
                }
            )
            .execute()
        )
        return {"subject": res.data[0]}
    except Exception as exc:
        if _is_missing_table_error(exc):
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Run supabase/migrations/003_college_upgrade.sql in Supabase SQL Editor first to enable Subjects.",
            )
        if "duplicate" in str(exc).lower() or "23505" in str(exc):
            raise HTTPException(status_code=409, detail="Subject code already exists.")
        raise HTTPException(status_code=400, detail=str(exc))


@router.put("/subjects/{subject_id}")
def update_subject(subject_id: str, req: SubjectUpdate):
    db = get_supabase_admin()
    updates = req.model_dump(exclude_unset=True)
    if "code" in updates and updates["code"]:
        updates["code"] = updates["code"].strip().upper()
    res = db.table("subjects").update(updates).eq("id", subject_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Subject not found.")
    return {"subject": res.data[0]}


@router.delete("/subjects/{subject_id}")
def delete_subject(subject_id: str, hard_delete: bool = False):
    db = get_supabase_admin()
    existing = db.table("subjects").select("id").eq("id", subject_id).limit(1).execute()
    if not existing.data:
        raise HTTPException(status_code=404, detail="Subject not found.")
    if hard_delete:
        db.table("subjects").delete().eq("id", subject_id).execute()
        return {"message": "Subject deleted permanently."}
    db.table("subjects").update({"is_active": False}).eq("id", subject_id).execute()
    return {"message": "Subject deactivated safely."}


# -----------------------------------------------------------------------------
# FACULTY / TEACHER MANAGEMENT
# -----------------------------------------------------------------------------
@router.get("/teachers")
def list_teachers(search: Optional[str] = None):
    db = get_supabase_admin()
    teachers = db.table("teachers").select("*").order("created_at", desc=True).execute().data or []

    assignments_res = (
        db.table("teacher_assignments")
        .select("id, teacher_id, class_id, section_id, is_class_teacher, classes(name), sections(name)")
        .execute()
    )
    by_teacher: dict = {}
    for a in assignments_res.data or []:
        by_teacher.setdefault(a["teacher_id"], []).append(a)

    for t in teachers:
        t["assignments"] = by_teacher.get(t["id"], [])

    if search:
        s = search.lower()
        teachers = [
            t
            for t in teachers
            if s in (t.get("full_name") or "").lower()
            or s in (t.get("employee_id") or "").lower()
            or s in (t.get("login_id") or "").lower()
            or s in (t.get("email") or "").lower()
            or s in (t.get("department") or "").lower()
        ]
    return {"teachers": teachers}


@router.post("/teachers", status_code=status.HTTP_201_CREATED)
def create_teacher(req: TeacherCreate, admin: UserProfile = Depends(require_roles([UserRole.ADMIN]))):
    db = get_supabase_admin()
    login_id = (req.login_id or req.employee_id).strip().upper()
    if len(login_id) < 3:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Login ID (or Employee ID) must be at least 3 characters.",
        )

    dup = (
        db.table("teachers")
        .select("id")
        .or_(f"employee_id.eq.{req.employee_id.strip()},login_id.eq.{login_id},email.eq.{str(req.email).lower()}")
        .limit(1)
        .execute()
    )
    if dup.data:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A faculty account with the same Employee ID, Login ID, or email already exists.",
        )

    profile_id = create_auth_user(
        email=str(req.email).lower(),
        password=req.password,
        metadata={"role": "teacher", "full_name": req.full_name.strip(), "login_id": login_id},
    )

    try:
        db.table("profiles").insert(
            {
                "id": profile_id,
                "role": "teacher",
                "login_id": login_id,
                "full_name": req.full_name.strip(),
                "email": str(req.email).lower(),
                "mobile": req.mobile,
                "is_active": True,
            }
        ).execute()

        teacher_payload: dict = {
            "profile_id": profile_id,
            "employee_id": req.employee_id.strip(),
            "full_name": req.full_name.strip(),
            "email": str(req.email).lower(),
            "mobile": req.mobile,
            "login_id": login_id,
            "department": req.department,
            "is_active": True,
            "created_by": admin.id,
        }
        t_res = db.table("teachers").insert(teacher_payload).execute()
        teacher = t_res.data[0]

        if req.assignments:
            rows = [
                {
                    "teacher_id": teacher["id"],
                    "class_id": a.class_id,
                    "section_id": a.section_id,
                    "is_class_teacher": a.is_class_teacher,
                    "assigned_by": admin.id,
                }
                for a in req.assignments
            ]
            db.table("teacher_assignments").insert(rows).execute()
    except Exception as exc:
        try:
            db.auth.admin.delete_user(profile_id)
        except Exception:
            pass
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    log_activity(
        action="create_faculty",
        actor_profile_id=admin.id,
        actor_name=admin.full_name,
        teacher_id=teacher["id"],
        new_value={"employee_id": teacher["employee_id"], "login_id": login_id, "department": req.department},
        notification_title="New Faculty Added",
        notification_message=f"Admin added faculty {teacher['full_name']} ({login_id}).",
    )

    return {"teacher": teacher, "login_id": login_id}


@router.put("/teachers/{teacher_id}")
def update_teacher(teacher_id: str, req: TeacherUpdate):
    db = get_supabase_admin()
    existing = db.table("teachers").select("*").eq("id", teacher_id).limit(1).execute()
    if not existing.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Faculty member not found.")
    teacher = existing.data[0]

    updates = {k: v for k, v in req.model_dump(exclude_unset=True).items()}
    if "email" in updates and updates["email"]:
        updates["email"] = str(updates["email"]).lower()

    if updates:
        db.table("teachers").update(updates).eq("id", teacher_id).execute()
        profile_updates = {k: updates[k] for k in ("full_name", "email", "mobile", "is_active") if k in updates}
        if profile_updates:
            db.table("profiles").update(profile_updates).eq("id", teacher["profile_id"]).execute()

    refreshed = db.table("teachers").select("*").eq("id", teacher_id).limit(1).execute()
    return {"teacher": refreshed.data[0]}


@router.delete("/teachers/{teacher_id}")
def deactivate_or_delete_teacher(
    teacher_id: str,
    hard_delete: bool = False,
    admin: UserProfile = Depends(require_roles([UserRole.ADMIN])),
):
    db = get_supabase_admin()
    existing = db.table("teachers").select("*").eq("id", teacher_id).limit(1).execute()
    if not existing.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Faculty member not found.")
    teacher = existing.data[0]

    if hard_delete:
        # Prevent permanent deletion when attendance sessions exist to preserve historical records
        ses_cnt = (
            db.table("attendance_sessions")
            .select("id", count="exact")
            .eq("teacher_id", teacher_id)
            .execute()
            .count
            or 0
        )
        if ses_cnt > 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Cannot permanently delete {teacher['full_name']}: {ses_cnt} attendance session(s) are linked. "
                    "Deactivate this faculty account instead to preserve historical attendance records."
                ),
            )
        db.table("teacher_assignments").delete().eq("teacher_id", teacher_id).execute()
        db.table("teachers").delete().eq("id", teacher_id).execute()
        try:
            db.table("profiles").delete().eq("id", teacher["profile_id"]).execute()
            db.auth.admin.delete_user(teacher["profile_id"])
        except Exception:
            pass
        return {"message": f"Faculty account '{teacher['full_name']}' permanently deleted."}

    db.table("teachers").update({"is_active": False}).eq("id", teacher_id).execute()
    db.table("profiles").update({"is_active": False}).eq("id", teacher["profile_id"]).execute()
    log_activity(
        action="deactivate_faculty",
        actor_profile_id=admin.id,
        actor_name=admin.full_name,
        teacher_id=teacher_id,
        reason="Deactivated by College Administrator",
        notify_admin=False,
    )
    return {"message": f"Faculty account '{teacher['full_name']}' deactivated safely. Historical records retained."}


@router.post("/teachers/{teacher_id}/reset-password")
def reset_teacher_password(teacher_id: str, req: TeacherPasswordReset):
    db = get_supabase_admin()
    existing = db.table("teachers").select("profile_id").eq("id", teacher_id).limit(1).execute()
    if not existing.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Faculty member not found.")
    reset_auth_user_password(existing.data[0]["profile_id"], req.new_password)
    return {"message": "Faculty password reset successfully."}


@router.post("/teachers/assign")
def assign_teacher_classes(
    req: TeacherAssignRequest,
    admin: UserProfile = Depends(require_roles([UserRole.ADMIN])),
):
    db = get_supabase_admin()
    db.table("teacher_assignments").delete().eq("teacher_id", req.teacher_id).execute()
    if req.assignments:
        rows = [
            {
                "teacher_id": req.teacher_id,
                "class_id": a.class_id,
                "section_id": a.section_id,
                "is_class_teacher": a.is_class_teacher,
                "assigned_by": admin.id,
            }
            for a in req.assignments
        ]
        db.table("teacher_assignments").insert(rows).execute()
    return {"message": "Faculty course, semester, and section assignments updated."}


# -----------------------------------------------------------------------------
# COURSES / SEMESTERS & SECTIONS (mapped safely onto classes/sections tables)
# -----------------------------------------------------------------------------
@router.get("/classes")
def list_classes():
    db = get_supabase_admin()
    classes = db.table("classes").select("*").order("display_order").order("name").execute().data or []
    sections = db.table("sections").select("*").order("name").execute().data or []
    students = db.table("students").select("class_id, section_id").eq("is_active", True).execute().data or []
    assignments = (
        db.table("teacher_assignments")
        .select("class_id, section_id, teacher_id, teachers(full_name)")
        .execute()
        .data
        or []
    )

    sec_by_class: dict = {}
    for s in sections:
        sec_id = s["id"]
        s["student_count"] = sum(1 for st in students if st["section_id"] == sec_id)
        s["teachers"] = [
            a["teachers"]["full_name"]
            for a in assignments
            if a["section_id"] == sec_id and a.get("teachers")
        ]
        sec_by_class.setdefault(s["class_id"], []).append(s)

    for c in classes:
        c["sections"] = sec_by_class.get(c["id"], [])
        c["student_count"] = sum(1 for st in students if st["class_id"] == c["id"])

    return {"classes": classes}


@router.post("/classes", status_code=status.HTTP_201_CREATED)
def create_class(req: ClassCreate, admin: UserProfile = Depends(require_roles([UserRole.ADMIN]))):
    db = get_supabase_admin()
    try:
        res = (
            db.table("classes")
            .insert(
                {
                    "name": req.name.strip(),
                    "display_order": req.display_order,
                    "description": req.description,
                    "created_by": admin.id,
                }
            )
            .execute()
        )
        return {"class": res.data[0]}
    except Exception as exc:
        if "duplicate" in str(exc).lower() or "23505" in str(exc):
            raise HTTPException(status_code=409, detail="A course/semester with this name already exists.")
        raise HTTPException(status_code=400, detail=str(exc))


@router.put("/classes/{class_id}")
def update_class(class_id: str, req: ClassUpdate):
    db = get_supabase_admin()
    updates = req.model_dump(exclude_unset=True)
    res = db.table("classes").update(updates).eq("id", class_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Course/Semester not found.")
    return {"class": res.data[0]}


@router.delete("/classes/{class_id}")
def delete_class(class_id: str):
    db = get_supabase_admin()
    stu_cnt = db.table("students").select("id", count="exact").eq("class_id", class_id).execute().count or 0
    if stu_cnt > 0:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot delete course/semester: {stu_cnt} student(s) are enrolled. Move or deactivate them first.",
        )
    ses_cnt = db.table("attendance_sessions").select("id", count="exact").eq("class_id", class_id).execute().count or 0
    if ses_cnt > 0:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot delete course/semester: {ses_cnt} attendance session(s) exist in history.",
        )
    db.table("classes").delete().eq("id", class_id).execute()
    return {"message": "Course/Semester deleted."}


@router.post("/sections", status_code=status.HTTP_201_CREATED)
def create_section(req: SectionCreate):
    db = get_supabase_admin()
    try:
        res = (
            db.table("sections")
            .insert({"class_id": req.class_id, "name": req.name.strip().upper(), "capacity": req.capacity})
            .execute()
        )
        return {"section": res.data[0]}
    except Exception as exc:
        if "duplicate" in str(exc).lower() or "23505" in str(exc):
            raise HTTPException(status_code=409, detail="This section already exists for the selected course/semester.")
        raise HTTPException(status_code=400, detail=str(exc))


@router.put("/sections/{section_id}")
def update_section(section_id: str, req: SectionUpdate):
    db = get_supabase_admin()
    updates = req.model_dump(exclude_unset=True)
    res = db.table("sections").update(updates).eq("id", section_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Section not found.")
    return {"section": res.data[0]}


@router.delete("/sections/{section_id}")
def delete_section(section_id: str):
    db = get_supabase_admin()
    stu_cnt = db.table("students").select("id", count="exact").eq("section_id", section_id).execute().count or 0
    if stu_cnt > 0:
        raise HTTPException(
            status_code=409,
            detail=f"Cannot delete section: {stu_cnt} student(s) are currently assigned.",
        )
    db.table("sections").delete().eq("id", section_id).execute()
    return {"message": "Section deleted."}


# -----------------------------------------------------------------------------
# STUDENT MANAGEMENT (Admin view + Safe Delete/Deactivate)
# -----------------------------------------------------------------------------
@router.get("/students")
def list_students(
    class_id: Optional[str] = None,
    section_id: Optional[str] = None,
    search: Optional[str] = None,
):
    db = get_supabase_admin()
    query = db.table("students").select("*, classes(name), sections(name)").order("created_at", desc=True)
    if class_id:
        query = query.eq("class_id", class_id)
    if section_id:
        query = query.eq("section_id", section_id)
    students = query.execute().data or []

    if search:
        s = search.lower()
        students = [
            st
            for st in students
            if s in (st.get("full_name") or "").lower()
            or s in (st.get("roll_number") or "").lower()
            or s in (st.get("admission_number") or "").lower()
        ]

    for st in students:
        st["photo_url"] = get_signed_photo_url(st.get("photo_path"))
    return {"students": students}


@router.put("/students/{student_id}")
def admin_update_student(
    student_id: str,
    req: StudentUpdate,
    admin: UserProfile = Depends(require_roles([UserRole.ADMIN])),
):
    db = get_supabase_admin()
    updates = req.model_dump(exclude_unset=True)
    if "date_of_birth" in updates and updates["date_of_birth"] is not None:
        updates["date_of_birth"] = updates["date_of_birth"].isoformat()
    updates["updated_by"] = admin.id
    res = db.table("students").update(updates).eq("id", student_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Student not found.")
    return {"student": res.data[0]}


@router.delete("/students/{student_id}")
def admin_delete_student(
    student_id: str,
    hard_delete: bool = False,
    admin: UserProfile = Depends(require_roles([UserRole.ADMIN])),
):
    db = get_supabase_admin()
    existing_res = db.table("students").select("*").eq("id", student_id).limit(1).execute()
    if not existing_res.data:
        raise HTTPException(status_code=404, detail="Student not found.")
    student = existing_res.data[0]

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
                    f"Cannot permanently delete {student['full_name']}: {rec_cnt} attendance record(s) exist. "
                    "Deactivate this student instead to preserve historical attendance and reports."
                ),
            )
        db.table("face_embeddings").delete().eq("student_id", student_id).execute()
        db.table("face_profiles").delete().eq("student_id", student_id).execute()
        db.table("student_credentials").delete().eq("student_id", student_id).execute()
        db.table("students").delete().eq("id", student_id).execute()
        if student.get("profile_id"):
            try:
                db.table("profiles").delete().eq("id", student["profile_id"]).execute()
                db.auth.admin.delete_user(student["profile_id"])
            except Exception:
                pass
        return {"message": f"Student '{student['full_name']}' and face profile permanently deleted."}

    db.table("students").update({"is_active": False, "updated_by": admin.id}).eq("id", student_id).execute()
    if student.get("profile_id"):
        db.table("profiles").update({"is_active": False}).eq("id", student["profile_id"]).execute()
    log_activity(
        action="deactivate_student",
        actor_profile_id=admin.id,
        actor_name=admin.full_name,
        student_id=student_id,
        student_name=student["full_name"],
        class_id=student["class_id"],
        section_id=student["section_id"],
        reason="Archived by College Administrator",
        notify_admin=False,
    )
    return {"archived": True, "message": f"Student '{student['full_name']}' archived safely. Attendance history preserved."}


@router.get("/students/archived")
def list_archived_students():
    db = get_supabase_admin()
    rows = (
        db.table("students")
        .select("*, classes(name), sections(name)")
        .eq("is_active", False)
        .order("updated_at", desc=True)
        .execute()
        .data
        or []
    )
    for st in rows:
        st["photo_url"] = get_signed_photo_url(st.get("photo_path"))
    return {"students": rows}


@router.post("/students/{student_id}/restore")
def restore_archived_student(
    student_id: str,
    admin: UserProfile = Depends(require_roles([UserRole.ADMIN])),
):
    db = get_supabase_admin()
    existing_res = db.table("students").select("*").eq("id", student_id).limit(1).execute()
    if not existing_res.data:
        raise HTTPException(status_code=404, detail="Student not found.")
    student = existing_res.data[0]
    if student.get("is_active"):
        return {"restored": True, "student": student, "message": f"Student '{student['full_name']}' is already active."}

    db.table("students").update({"is_active": True, "updated_by": admin.id}).eq("id", student_id).execute()
    if student.get("profile_id"):
        db.table("profiles").update({"is_active": True}).eq("id", student["profile_id"]).execute()

    log_deletion_audit(
        actor_profile_id=admin.id,
        actor_name=admin.full_name,
        actor_role=admin.role.value,
        entity_type="student",
        entity_id=student_id,
        entity_label=f"{student['full_name']} (Roll: {student['roll_number']}, Adm: {student['admission_number']})",
        deletion_mode="restored",
        details={"class_id": student["class_id"], "section_id": student["section_id"]},
    )
    return {
        "restored": True,
        "student_id": student_id,
        "message": f"Student '{student['full_name']}' restored to active status with all history and biometrics intact.",
    }


# -----------------------------------------------------------------------------
# ATTENDANCE MONITORING, STAGES & SETTINGS
# -----------------------------------------------------------------------------
@router.get("/attendance")
def monitor_attendance(
    attendance_date: Optional[str] = None,
    class_id: Optional[str] = None,
    section_id: Optional[str] = None,
):
    db = get_supabase_admin()
    target_date = attendance_date or date.today().isoformat()
    query = (
        db.table("attendance_sessions")
        .select(
            "*, classes(name), sections(name), teachers(full_name), attendance_stages(stage_number, name, start_time, end_time)"
        )
        .eq("attendance_date", target_date)
        .order("started_at", desc=True)
    )
    if class_id:
        query = query.eq("class_id", class_id)
    if section_id:
        query = query.eq("section_id", section_id)
    sessions = query.execute().data or []

    corrections = (
        db.table("attendance_corrections")
        .select("*, students(full_name, roll_number), teachers(full_name)")
        .order("created_at", desc=True)
        .limit(50)
        .execute()
        .data
        or []
    )

    stages = db.table("attendance_stages").select("*").order("stage_number").execute().data or []
    return {
        "date": target_date,
        "sessions": sessions,
        "stages": stages,
        "recent_corrections": corrections,
    }


@router.get("/stages")
def list_stages():
    db = get_supabase_admin()
    return {"stages": db.table("attendance_stages").select("*").order("stage_number").execute().data or []}


@router.put("/stages/{stage_id}")
def update_stage(
    stage_id: str,
    req: AttendanceStageUpdate,
    admin: UserProfile = Depends(require_roles([UserRole.ADMIN])),
):
    db = get_supabase_admin()
    updates = req.model_dump(exclude_unset=True)
    updates["updated_by"] = admin.id
    res = db.table("attendance_stages").update(updates).eq("id", stage_id).execute()
    if not res.data:
        raise HTTPException(status_code=404, detail="Attendance session slot not found.")
    return {"stage": res.data[0]}


@router.get("/settings")
def list_settings():
    db = get_supabase_admin()
    return {"settings": db.table("system_settings").select("*").order("key").execute().data or []}


@router.put("/settings/{key}")
def update_setting(
    key: str,
    req: SystemSettingUpdate,
    admin: UserProfile = Depends(require_roles([UserRole.ADMIN])),
):
    db = get_supabase_admin()
    res = (
        db.table("system_settings")
        .upsert(
            {
                "key": key,
                "value": req.value,
                "description": req.description,
                "updated_by": admin.id,
            }
        )
        .execute()
    )
    return {"setting": res.data[0]}


# -----------------------------------------------------------------------------
# ACTIVITY LOGS & NOTIFICATIONS (with safe delete/clear)
# -----------------------------------------------------------------------------
@router.get("/activity")
def list_activity_logs(
    teacher_id: Optional[str] = None,
    action: Optional[str] = None,
    limit: int = Query(100, ge=1, le=500),
):
    db = get_supabase_admin()
    query = (
        db.table("teacher_activity_logs")
        .select("*, classes(name), sections(name)")
        .order("created_at", desc=True)
        .limit(limit)
    )
    if teacher_id:
        query = query.eq("teacher_id", teacher_id)
    if action:
        query = query.eq("action", action)
    return {"logs": query.execute().data or []}


@router.get("/notifications")
def list_notifications(limit: int = Query(50, ge=1, le=200)):
    db = get_supabase_admin()
    res = (
        db.table("notifications")
        .select("*")
        .eq("recipient_role", "admin")
        .order("created_at", desc=True)
        .limit(limit)
        .execute()
    )
    return {"notifications": res.data or []}


@router.post("/notifications/{notification_id}/read")
def mark_notification_read(notification_id: str):
    db = get_supabase_admin()
    db.table("notifications").update({"is_read": True}).eq("id", notification_id).execute()
    return {"message": "Marked as read."}


@router.delete("/notifications/{notification_id}")
def delete_notification(notification_id: str):
    db = get_supabase_admin()
    db.table("notifications").delete().eq("id", notification_id).execute()
    return {"message": "Notification deleted."}


@router.delete("/notifications")
def clear_read_notifications():
    db = get_supabase_admin()
    db.table("notifications").delete().eq("recipient_role", "admin").eq("is_read", True).execute()
    return {"message": "Cleared all read notifications."}


# -----------------------------------------------------------------------------
# REPORTS & CSV/PDF EXPORTS
# -----------------------------------------------------------------------------
@router.get("/reports")
def generate_report(
    report_type: str = Query("daily", pattern="^(daily|weekly|monthly|class|section|student|activity)$"),
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    class_id: Optional[str] = None,
    section_id: Optional[str] = None,
    student_id: Optional[str] = None,
    export: Optional[str] = Query(None, pattern="^(csv|pdf)$"),
):
    db = get_supabase_admin()
    today = date.today()
    if not end_date:
        end_date = today.isoformat()
    if not start_date:
        if report_type == "weekly":
            start_date = (today - timedelta(days=7)).isoformat()
        elif report_type == "monthly":
            start_date = (today - timedelta(days=30)).isoformat()
        else:
            start_date = today.isoformat()

    if report_type == "activity":
        rows_raw = (
            db.table("teacher_activity_logs")
            .select("created_at, actor_name, action, student_name, reason, classes(name), sections(name)")
            .gte("created_at", f"{start_date}T00:00:00")
            .lte("created_at", f"{end_date}T23:59:59")
            .order("created_at", desc=True)
            .execute()
            .data
            or []
        )
        headers = ["Date/Time", "Faculty", "Action", "Student", "Course/Sem", "Section", "Reason"]
        table_rows = [
            [
                r.get("created_at", "")[:19].replace("T", " "),
                r.get("actor_name", ""),
                r.get("action", ""),
                r.get("student_name", ""),
                (r.get("classes") or {}).get("name", ""),
                (r.get("sections") or {}).get("name", ""),
                r.get("reason", ""),
            ]
            for r in rows_raw
        ]
    else:
        q = (
            db.table("attendance_records")
            .select(
                "attendance_date, status, verification_method, confidence_score, is_manually_modified, "
                "students(full_name, roll_number), classes(name), sections(name), attendance_stages(name)"
            )
            .gte("attendance_date", start_date)
            .lte("attendance_date", end_date)
            .order("attendance_date", desc=True)
        )
        if class_id:
            q = q.eq("class_id", class_id)
        if section_id:
            q = q.eq("section_id", section_id)
        if student_id:
            q = q.eq("student_id", student_id)
        rows_raw = q.execute().data or []
        headers = ["Date", "Session", "Course/Sem", "Section", "Roll No", "Student", "Status", "Method", "Modified"]
        table_rows = [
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

    if export == "csv":
        data = generate_csv_bytes(headers, table_rows)
        return Response(
            content=data,
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="college_attendance_{report_type}_{start_date}.csv"'},
        )
    if export == "pdf":
        data = generate_pdf_bytes(
            title=f"College Attendance Report ({report_type.title()})",
            subtitle=f"Period: {start_date} to {end_date} | Records: {len(table_rows)}",
            headers=headers,
            rows=table_rows[:500],
        )
        return Response(
            content=data,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="college_attendance_{report_type}_{start_date}.pdf"'},
        )

    return {
        "report_type": report_type,
        "start_date": start_date,
        "end_date": end_date,
        "headers": headers,
        "rows": table_rows,
        "total": len(table_rows),
    }
