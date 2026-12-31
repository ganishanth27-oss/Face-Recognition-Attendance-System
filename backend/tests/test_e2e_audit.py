"""
Comprehensive End-to-End Audit Test Suite
Tests all 17 core requirements + negative/edge cases against the live FastAPI app
and live Supabase PostgreSQL/Auth instance. Cleans up all test data on teardown.
"""
import base64
import uuid
import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.core.security import encrypt_embedding, decrypt_embedding
from app.database.supabase_client import get_supabase_admin
from app.face_recognition.embedder import FaceEmbedder
from app.face_recognition.detector import FaceDetector
from app.models.domain import RecognitionState

client = TestClient(app)


def _make_blank_b64(brightness: int = 128, w: int = 320, h: int = 240) -> str:
    img = np.full((h, w, 3), brightness, dtype=np.uint8)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii")


def test_health_and_config():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["supabase_configured"] is True


def test_unauthorized_api_requests():
    for path in [
        "/api/auth/me",
        "/api/admin/dashboard",
        "/api/admin/teachers",
        "/api/teachers/dashboard",
        "/api/students/profile",
        "/api/face/model-info",
    ]:
        res = client.get(path)
        assert res.status_code == 401, f"Expected 401 on {path}, got {res.status_code}"

    # Invalid bearer token
    res = client.get("/api/admin/dashboard", headers={"Authorization": "Bearer invalid-token-xyz"})
    assert res.status_code == 401


def test_fernet_embedding_encryption_roundtrip():
    vec = [0.123456, -0.654321, 0.0, 0.999999] * 32
    enc = encrypt_embedding(vec)
    assert isinstance(enc, str) and enc.startswith("\\x")
    dec = decrypt_embedding(enc)
    assert len(dec) == len(vec)
    assert np.allclose(dec, vec, atol=1e-6)


def test_detector_and_embedder_quality_and_matching():
    det = FaceDetector()
    emb = FaceEmbedder()

    # Check detector loaded without OpenCV 5 AttributeError
    assert det.detector_name != "unavailable", f"Detector failed to load: {det.detector_name}"

    # Low lighting / blank image quality checks
    dark_img = np.full((240, 320, 3), 10, dtype=np.uint8)
    q_dark = det.assess_quality(dark_img)
    assert q_dark.valid is False
    assert any("dark" in i.lower() or "lighting" in i.lower() for i in q_dark.issues)
    assert any("no face" in i.lower() for i in q_dark.issues)

    # Matching thresholds: recognized vs uncertain vs unknown
    ref = list(np.eye(1, 128, 0, dtype=np.float32).flatten())
    other = list(np.eye(1, 128, 1, dtype=np.float32).flatten())
    gallery = {"stu-1": [ref]}

    # Exact match -> RECOGNIZED
    mid, score, state, _ = emb.match_embeddings([ref], gallery, threshold_high=0.68, threshold_low=0.50)
    assert state == RecognitionState.RECOGNIZED
    assert mid == "stu-1"
    assert score >= 0.99

    # Orthogonal vector -> NOT_RECOGNIZED
    mid, score, state, _ = emb.match_embeddings([other], gallery, threshold_high=0.68, threshold_low=0.50)
    assert state == RecognitionState.NOT_RECOGNIZED
    assert mid is None

    # Synthetic uncertain vector (~0.58 cosine similarity) -> NEEDS_VERIFICATION
    uncertain = np.zeros(128, dtype=np.float32)
    uncertain[0] = 0.58
    uncertain[1] = np.sqrt(1.0 - 0.58 ** 2)
    mid, score, state, _ = emb.match_embeddings([uncertain.tolist()], gallery, threshold_high=0.68, threshold_low=0.50)
    assert state == RecognitionState.NEEDS_VERIFICATION
    assert mid == "stu-1"


def test_full_live_rbac_attendance_correction_and_reports():
    """
    Creates temporary Admin, Teacher, and Student users in live Supabase,
    tests every workflow end-to-end, then deletes every temporary record.
    """
    db = get_supabase_admin()
    tag = uuid.uuid4().hex[:8].upper()

    admin_email = f"audit_admin_{tag.lower()}@example.com"
    admin_login = f"ADM_{tag}"
    admin_pw = "AuditAdmin#123"
    admin_uid = None

    teacher_id = None
    teacher_uid = None
    teacher_email = f"audit_tch_{tag.lower()}@example.com"
    teacher_login = f"TCH_{tag}"
    teacher_pw = "AuditTeach#123"

    student_id = None
    student_uid = None
    student_login = f"STU_{tag}"
    student_pw = "AuditStud#123"
    session_id = None

    try:
        # Grab seeded class/section/stages
        classes = db.table("classes").select("id, name").order("display_order").limit(2).execute().data
        assert len(classes) >= 2
        cls1_id = classes[0]["id"]
        cls2_id = classes[1]["id"]
        sec1 = db.table("sections").select("id").eq("class_id", cls1_id).limit(1).execute().data[0]
        sec2 = db.table("sections").select("id").eq("class_id", cls2_id).limit(1).execute().data[0]
        stages = db.table("attendance_stages").select("id, stage_number").order("stage_number").execute().data
        assert len(stages) == 4

        # 1. Create temp Admin & test secure login + invalid password rejection
        admin_user = db.auth.admin.create_user(
            {"email": admin_email, "password": admin_pw, "email_confirm": True}
        ).user
        admin_uid = str(admin_user.id)
        db.table("profiles").insert({
            "id": admin_uid, "role": "admin", "login_id": admin_login,
            "full_name": "Audit Admin", "email": admin_email, "is_active": True
        }).execute()

        bad_login = client.post("/api/auth/login", json={"login_id": admin_login, "password": "WrongPassword!"})
        assert bad_login.status_code == 401

        adm_login_res = client.post("/api/auth/login", json={
            "login_id": admin_login, "password": admin_pw, "expected_role": "admin"
        })
        assert adm_login_res.status_code == 200, adm_login_res.text
        admin_hdr = {"Authorization": f"Bearer {adm_login_res.json()['access_token']}"}

        # Wrong portal role rejected
        wrong_role = client.post("/api/auth/login", json={
            "login_id": admin_login, "password": admin_pw, "expected_role": "student"
        })
        assert wrong_role.status_code == 403

        # 2. Admin creates teacher account
        t_res = client.post("/api/admin/teachers", headers=admin_hdr, json={
            "full_name": "Audit Teacher",
            "employee_id": f"EMP_{tag}",
            "email": teacher_email,
            "login_id": teacher_login,
            "password": teacher_pw,
            "mobile": "9999999999",
        })
        assert t_res.status_code == 201, t_res.text
        teacher_id = t_res.json()["teacher"]["id"]
        teacher_uid = t_res.json()["teacher"]["profile_id"]

        # 3. Admin assigns teacher to class1/sec1 ONLY
        a_res = client.post("/api/admin/teachers/assign", headers=admin_hdr, json={
            "teacher_id": teacher_id,
            "assignments": [{"class_id": cls1_id, "section_id": sec1["id"], "is_class_teacher": True}],
        })
        assert a_res.status_code == 200

        # 4. Teacher logs in with admin-created credentials
        tch_login_res = client.post("/api/auth/login", json={
            "login_id": teacher_login, "password": teacher_pw, "expected_role": "teacher"
        })
        assert tch_login_res.status_code == 200, tch_login_res.text
        tch_hdr = {"Authorization": f"Bearer {tch_login_res.json()['access_token']}"}

        # Teacher RBAC: cannot access Admin endpoint
        assert client.get("/api/admin/dashboard", headers=tch_hdr).status_code == 403
        # Teacher RBAC: cannot register student in UNASSIGNED class2/sec2
        unassigned = client.post("/api/teachers/students", headers=tch_hdr, json={
            "full_name": "Blocked Student", "roll_number": "99", "admission_number": f"BLK_{tag}",
            "class_id": cls2_id, "section_id": sec2["id"], "parent_name": "Parent", "parent_mobile": "1234567890",
            "login_id": f"BLK_{tag}", "password": "Password123!"
        })
        assert unassigned.status_code == 403

        # 5. Teacher registers student in assigned class1/sec1
        s_res = client.post("/api/teachers/students", headers=tch_hdr, json={
            "full_name": "Audit Student", "roll_number": "101", "admission_number": f"ADMNO_{tag}",
            "class_id": cls1_id, "section_id": sec1["id"], "gender": "male",
            "parent_name": "Audit Parent", "parent_mobile": "8888888888",
            "login_id": student_login, "password": student_pw,
        })
        assert s_res.status_code == 201, s_res.text
        student_id = s_res.json()["student"]["id"]
        student_uid = s_res.json()["student"]["profile_id"]

        # 6. Duplicate roll number prevented
        dup_res = client.post("/api/teachers/students", headers=tch_hdr, json={
            "full_name": "Dup Student", "roll_number": "101", "admission_number": f"ADMNO2_{tag}",
            "class_id": cls1_id, "section_id": sec1["id"], "parent_name": "Parent", "parent_mobile": "7777777777",
            "login_id": f"DUP_{tag}", "password": "Password123!",
        })
        assert dup_res.status_code == 409

        # 11. Four-stage attendance: Stage 1 start & submit
        st_res = client.post("/api/teachers/attendance/start", headers=tch_hdr, json={
            "class_id": cls1_id, "section_id": sec1["id"], "stage_id": stages[0]["id"]
        })
        assert st_res.status_code == 200, st_res.text
        session_id = st_res.json()["session"]["id"]
        rec_id = st_res.json()["roster"][0]["attendance_record_id"]

        sub_res = client.post("/api/teachers/attendance/submit", headers=tch_hdr, json={
            "session_id": session_id,
            "records": [{"student_id": student_id, "status": "present", "verification_method": "manual"}],
            "mark_complete": True,
        })
        assert sub_res.status_code == 200, sub_res.text
        assert sub_res.json()["session"]["status"] == "completed"

        # 12. Duplicate attendance submission blocked!
        dup_sub = client.post("/api/teachers/attendance/submit", headers=tch_hdr, json={
            "session_id": session_id,
            "records": [{"student_id": student_id, "status": "absent", "verification_method": "manual"}],
            "mark_complete": True,
        })
        assert dup_sub.status_code == 409, f"Expected 409 duplicate block, got {dup_sub.status_code}"

        # 13. Manual correction requires valid reason (reject empty/short reason)
        bad_corr = client.post("/api/teachers/attendance/correct", headers=tch_hdr, json={
            "student_id": student_id, "attendance_record_id": rec_id,
            "new_status": "late", "reason": "x"
        })
        assert bad_corr.status_code == 422

        ok_corr = client.post("/api/teachers/attendance/correct", headers=tch_hdr, json={
            "student_id": student_id, "attendance_record_id": rec_id,
            "new_status": "late", "reason": "Verified arriving late due to bus delay."
        })
        assert ok_corr.status_code == 200, ok_corr.text

        # 14. Admin dashboard sees teacher activity & notification immediately
        logs_res = client.get("/api/admin/activity", headers=admin_hdr)
        assert logs_res.status_code == 200
        actions = [l["action"] for l in logs_res.json()["logs"]]
        assert "register_student" in actions
        assert "complete_attendance_stage" in actions
        assert "manual_attendance_correction" in actions

        notifs_res = client.get("/api/admin/notifications", headers=admin_hdr)
        assert notifs_res.status_code == 200
        assert len(notifs_res.json()["notifications"]) >= 3

        # 15. Student logs in & sees only own attendance (cannot access admin/teacher APIs)
        stu_login_res = client.post("/api/auth/login", json={
            "login_id": student_login, "password": student_pw, "expected_role": "student"
        })
        assert stu_login_res.status_code == 200, stu_login_res.text
        stu_hdr = {"Authorization": f"Bearer {stu_login_res.json()['access_token']}"}
        assert client.get("/api/admin/dashboard", headers=stu_hdr).status_code == 403
        assert client.get("/api/teachers/students", headers=stu_hdr).status_code == 403

        own_today = client.get("/api/students/attendance/today", headers=stu_hdr)
        assert own_today.status_code == 200
        s1_status = next(s["status"] for s in own_today.json()["stages"] if s["stage_number"] == 1)
        assert s1_status == "late"

        # 17. CSV and PDF report exports work
        csv_res = client.get("/api/admin/reports?report_type=daily&export=csv", headers=admin_hdr)
        assert csv_res.status_code == 200
        assert "text/csv" in csv_res.headers["content-type"]
        assert b"Audit Student" in csv_res.content

        pdf_res = client.get("/api/admin/reports?report_type=daily&export=pdf", headers=admin_hdr)
        assert pdf_res.status_code == 200
        assert "application/pdf" in pdf_res.headers["content-type"]
        assert pdf_res.content.startswith(b"%PDF")

        # 18. Regression test for Add Faculty HTTP 422 fix (empty optional strings normalized)
        fac2_email = f"audit_fac2_{tag.lower()}@example.com"
        fac2_res = client.post("/api/admin/teachers", headers=admin_hdr, json={
            "full_name": "Empty Opts Faculty",
            "employee_id": f"FAC_{tag}",
            "email": fac2_email,
            "mobile": "",
            "login_id": "",
            "department": "",
            "password": "StrongPassword#1",
        })
        assert fac2_res.status_code == 201, f"Expected 201 with empty optional fields, got {fac2_res.status_code}: {fac2_res.text}"
        fac2_id = fac2_res.json()["teacher"]["id"]

        # Safe permanent delete of faculty with NO attendance sessions succeeds
        del_fac2 = client.delete(f"/api/admin/teachers/{fac2_id}?hard_delete=true", headers=admin_hdr)
        assert del_fac2.status_code == 200, del_fac2.text

        # Permanent delete of faculty WITH attendance sessions is safely BLOCKED (409)
        block_del_t = client.delete(f"/api/admin/teachers/{teacher_id}?hard_delete=true", headers=admin_hdr)
        assert block_del_t.status_code == 409, f"Expected 409 safe delete block, got {block_del_t.status_code}"

        # Soft deactivate faculty succeeds (200)
        soft_del_t = client.delete(f"/api/admin/teachers/{teacher_id}", headers=admin_hdr)
        assert soft_del_t.status_code == 200

        # Permanent delete of student WITH attendance records is safely BLOCKED (409)
        block_del_s = client.delete(f"/api/admin/students/{student_id}?hard_delete=true", headers=admin_hdr)
        assert block_del_s.status_code == 409, f"Expected 409 safe delete block, got {block_del_s.status_code}"

        # Soft deactivate student succeeds (200)
        soft_del_s = client.delete(f"/api/admin/students/{student_id}", headers=admin_hdr)
        assert soft_del_s.status_code == 200

    finally:
        # Clean up ALL temporary test rows & auth users
        if session_id:
            db.table("attendance_corrections").delete().eq("session_id", session_id).execute()
            db.table("attendance_records").delete().eq("session_id", session_id).execute()
            db.table("attendance_sessions").delete().eq("id", session_id).execute()
        if teacher_id:
            db.table("teacher_activity_logs").delete().eq("teacher_id", teacher_id).execute()
        db.table("notifications").delete().ilike("teacher_name", "Audit Teacher").execute()
        if student_id:
            db.table("student_credentials").delete().eq("student_id", student_id).execute()
            db.table("students").delete().eq("id", student_id).execute()
        if teacher_id:
            db.table("teacher_assignments").delete().eq("teacher_id", teacher_id).execute()
            db.table("teachers").delete().eq("id", teacher_id).execute()
        for uid in [student_uid, teacher_uid, admin_uid]:
            if uid:
                try:
                    db.table("profiles").delete().eq("id", uid).execute()
                except Exception:
                    pass
                try:
                    db.auth.admin.delete_user(uid)
                except Exception:
                    pass
