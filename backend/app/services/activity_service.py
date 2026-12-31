import logging
from typing import Any, Dict, Optional

from app.database.supabase_client import get_supabase_admin

logger = logging.getLogger(__name__)


def log_activity(
    action: str,
    actor_profile_id: str,
    actor_name: str,
    teacher_id: Optional[str] = None,
    student_id: Optional[str] = None,
    student_name: Optional[str] = None,
    class_id: Optional[str] = None,
    section_id: Optional[str] = None,
    class_name: Optional[str] = None,
    section_name: Optional[str] = None,
    previous_value: Optional[Dict[str, Any]] = None,
    new_value: Optional[Dict[str, Any]] = None,
    reason: Optional[str] = None,
    notify_admin: bool = True,
    notification_title: Optional[str] = None,
    notification_message: Optional[str] = None,
) -> None:
    """Persist a teacher activity log and optionally push an admin notification (triggers Realtime)."""
    try:
        db = get_supabase_admin()
        log_payload = {
            "teacher_id": teacher_id,
            "actor_profile_id": actor_profile_id,
            "actor_name": actor_name,
            "action": action,
            "student_id": student_id,
            "student_name": student_name,
            "class_id": class_id,
            "section_id": section_id,
            "previous_value": previous_value,
            "new_value": new_value,
            "reason": reason,
        }
        db.table("teacher_activity_logs").insert(log_payload).execute()

        if notify_admin:
            title = notification_title or action.replace("_", " ").title()
            parts = [f"{actor_name} performed {action.replace('_', ' ')}"]
            if student_name:
                parts.append(f"for {student_name}")
            if class_name or section_name:
                parts.append(f"({class_name or ''}{(' - ' + section_name) if section_name else ''})")
            if reason:
                parts.append(f"| Reason: {reason}")
            message = notification_message or " ".join(parts)

            db.table("notifications").insert(
                {
                    "recipient_role": "admin",
                    "title": title,
                    "message": message,
                    "teacher_name": actor_name,
                    "action": action,
                    "student_name": student_name,
                    "class_name": class_name,
                    "section_name": section_name,
                    "metadata": {
                        "teacher_id": teacher_id,
                        "student_id": student_id,
                        "class_id": class_id,
                        "section_id": section_id,
                    },
                }
            ).execute()
    except Exception as exc:
        logger.warning("Failed to record activity log '%s': %s", action, exc)
