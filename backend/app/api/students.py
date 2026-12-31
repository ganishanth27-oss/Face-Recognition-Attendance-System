from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.deps import require_roles
from app.database.supabase_client import get_supabase_admin
from app.models.domain import UserRole
from app.schemas.auth import UserProfile
from app.services.face_service import get_signed_photo_url

router = APIRouter(
    prefix="/students",
    tags=["Students"],
    dependencies=[Depends(require_roles([UserRole.STUDENT, UserRole.ADMIN]))],
)


def _resolve_student_id(user: UserProfile, override_id: Optional[str] = None) -> str:
    if user.role == UserRole.ADMIN and override_id:
        return override_id
    if not user.student_id:
        raise HTTPException(status_code=404, detail="Student profile not linked to this account.")
    return user.student_id


@router.get("/profile")
def get_own_profile(
    student_id: Optional[str] = None,
    user: UserProfile = Depends(require_roles([UserRole.STUDENT, UserRole.ADMIN])),
):
    sid = _resolve_student_id(user, student_id)
    db = get_supabase_admin()
    res = (
        db.table("students")
        .select("*, classes(name), sections(name)")
        .eq("id", sid)
        .limit(1)
        .execute()
    )
    if not res.data:
        raise HTTPException(status_code=404, detail="Student not found.")
    student = res.data[0]
    student["photo_url"] = get_signed_photo_url(student.get("photo_path"))
    return {"student": student}


@router.get("/attendance/today")
def get_today_attendance(
    student_id: Optional[str] = None,
    user: UserProfile = Depends(require_roles([UserRole.STUDENT, UserRole.ADMIN])),
):
    sid = _resolve_student_id(user, student_id)
    today = date.today().isoformat()
    db = get_supabase_admin()

    stages = db.table("attendance_stages").select("*").order("stage_number").execute().data or []
    records = (
        db.table("attendance_records")
        .select("*")
        .eq("student_id", sid)
        .eq("attendance_date", today)
        .execute()
        .data
        or []
    )
    rec_by_stage = {r["stage_id"]: r for r in records}

    stage_status = []
    for st in stages:
        rec = rec_by_stage.get(st["id"])
        stage_status.append(
            {
                "stage_id": st["id"],
                "stage_number": st["stage_number"],
                "name": st["name"],
                "start_time": st["start_time"],
                "end_time": st["end_time"],
                "status": rec["status"] if rec else "pending",
                "marked_at": rec["marked_at"] if rec else None,
                "is_manually_modified": rec["is_manually_modified"] if rec else False,
            }
        )
    return {"date": today, "stages": stage_status}


@router.get("/attendance/history")
def get_attendance_history(
    period: str = Query("monthly", pattern="^(daily|weekly|monthly)$"),
    student_id: Optional[str] = None,
    user: UserProfile = Depends(require_roles([UserRole.STUDENT, UserRole.ADMIN])),
):
    sid = _resolve_student_id(user, student_id)
    today = date.today()
    if period == "daily":
        start = today
    elif period == "weekly":
        start = today - timedelta(days=7)
    else:
        start = today - timedelta(days=30)

    db = get_supabase_admin()
    records = (
        db.table("attendance_records")
        .select("*, attendance_stages(stage_number, name, start_time, end_time)")
        .eq("student_id", sid)
        .gte("attendance_date", start.isoformat())
        .lte("attendance_date", today.isoformat())
        .order("attendance_date", desc=True)
        .execute()
        .data
        or []
    )

    present_count = sum(1 for r in records if r["status"] in ("present", "late"))
    absent_count = sum(1 for r in records if r["status"] == "absent")
    excused_count = sum(1 for r in records if r["status"] == "excused")
    pending_count = sum(1 for r in records if r["status"] == "pending")
    denom = present_count + absent_count
    percentage = round((present_count / denom) * 100, 1) if denom > 0 else 0.0

    # Unique day summary
    by_day: dict = {}
    for r in records:
        d = r["attendance_date"]
        by_day.setdefault(d, {"date": d, "present": 0, "absent": 0, "late": 0, "excused": 0, "pending": 0, "records": []})
        by_day[d][r["status"]] = by_day[d].get(r["status"], 0) + 1
        by_day[d]["records"].append(r)

    daily_summary = sorted(by_day.values(), key=lambda x: x["date"], reverse=True)
    present_days = sum(1 for d in daily_summary if d["present"] + d["late"] > 0)
    absent_days = sum(1 for d in daily_summary if d["absent"] > 0 and d["present"] + d["late"] == 0)

    return {
        "period": period,
        "start_date": start.isoformat(),
        "end_date": today.isoformat(),
        "summary": {
            "total_present_records": present_count,
            "total_absent_records": absent_count,
            "total_excused_records": excused_count,
            "total_pending_records": pending_count,
            "present_days": present_days,
            "absent_days": absent_days,
            "attendance_percentage": percentage,
        },
        "daily_summary": daily_summary,
        "records": records,
    }
