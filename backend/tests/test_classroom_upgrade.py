import numpy as np
from fastapi.testclient import TestClient

from app.face_recognition.tracker import DetectionInput, MultiFaceByteTracker
from app.main import app
from app.services.report_service import (
    generate_csv_bytes,
    generate_excel_bytes,
    generate_pdf_bytes,
)

client = TestClient(app)


def test_bytetrack_multi_face_confirmation_and_no_switch():
    tracker = MultiFaceByteTracker(min_confirm_frames=2, max_lost_frames=3)
    emb_a = np.eye(1, 128, 0, dtype=np.float32).flatten().tolist()
    emb_b = np.eye(1, 128, 1, dtype=np.float32).flatten().tolist()

    # Frame 1: two students appear simultaneously -> NOT confirmed on single frame!
    tracks_f1 = tracker.update(
        [
            DetectionInput(bbox=(20, 20, 80, 80), det_score=0.92, embedding=emb_a, matched_student_id="stu-A", match_confidence=0.88, match_state="recognized"),
            DetectionInput(bbox=(200, 20, 80, 80), det_score=0.89, embedding=emb_b, matched_student_id="stu-B", match_confidence=0.85, match_state="recognized"),
        ]
    )
    assert len(tracks_f1) == 2
    assert all(t.confirmed_student_id is None for t in tracks_f1)

    # Frame 2: slightly moved -> both promoted to confirmed identities with stable IDs
    tids_f1 = {t.track_id for t in tracks_f1}
    tracks_f2 = tracker.update(
        [
            DetectionInput(bbox=(25, 22, 80, 80), det_score=0.91, embedding=emb_a, matched_student_id="stu-A", match_confidence=0.90, match_state="recognized"),
            DetectionInput(bbox=(205, 21, 80, 80), det_score=0.87, embedding=emb_b, matched_student_id="stu-B", match_confidence=0.86, match_state="recognized"),
        ]
    )
    assert {t.track_id for t in tracks_f2} == tids_f1
    confirmed = {t.confirmed_student_id for t in tracks_f2}
    assert confirmed == {"stu-A", "stu-B"}

    # Frame 3: student A leaves, student B remains with low-confidence det (ByteTrack Stage 2)
    tracks_f3 = tracker.update(
        [
            DetectionInput(bbox=(208, 22, 80, 80), det_score=0.45, embedding=emb_b, matched_student_id="stu-B", match_confidence=0.82, match_state="recognized"),
        ]
    )
    assert len(tracks_f3) == 1
    assert tracks_f3[0].confirmed_student_id == "stu-B"


def test_export_generators_xlsx_csv_pdf():
    headers = ["Date", "Session", "Course/Sem", "Section", "Register No", "Student Name", "Status", "Method", "Modified"]
    rows = [["2026-12-31", "Lecture 1", "CSE Sem 3", "B", "24CS101", "Arun Kumar", "present", "face_auto", "No"]]
    sum_headers = ["Register No", "Student Name", "Course/Sem", "Section", "Total Conducted", "Present", "Absent", "Late", "Attendance %"]
    sum_rows = [["24CS101", "Arun Kumar", "CSE Sem 3", "B", 1, 1, 0, 0, "100.0%"]]

    xlsx = generate_excel_bytes(
        title="College Attendance Report",
        metadata=[("Faculty", "Harini A")],
        headers=headers,
        rows=rows,
        summary_headers=sum_headers,
        summary_rows=sum_rows,
    )
    assert xlsx.startswith(b"PK")  # valid OpenXML .xlsx zip archive
    assert len(xlsx) > 1000

    csv_b = generate_csv_bytes(headers, rows)
    assert b"Arun Kumar" in csv_b

    pdf_b = generate_pdf_bytes("College Attendance Report", "Faculty: Harini A", sum_headers, [[str(v) for v in r] for r in sum_rows])
    assert pdf_b.startswith(b"%PDF")


def test_new_endpoints_require_auth():
    assert client.post("/api/face/classroom/start", json={"session_id": "x", "class_id": "c", "section_id": "s"}).status_code == 401
    assert client.post("/api/face/classroom/process-frame", json={"session_id": "x", "image_base64": "abc"}).status_code == 401
    assert client.get("/api/face/classroom/x/status").status_code == 401
    assert client.post("/api/face/classroom/x/stop").status_code == 401
    assert client.get("/api/teachers/export?format=xlsx").status_code == 401
    assert client.get("/api/teachers/export?format=pdf").status_code == 401
    assert client.get("/api/teachers/export?format=csv").status_code == 401
