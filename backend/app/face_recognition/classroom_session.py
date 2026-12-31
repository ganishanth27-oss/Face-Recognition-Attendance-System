"""
Thread-safe manager for live whole-class automatic attendance recognition sessions.
Maintains per-session ByteTrack state, gallery embeddings (decrypted in RAM only for
the active session), recognized/uncertain sets, and duplicate prevention.
"""
import logging
import threading
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Dict, List, Optional

from app.core.security import decrypt_embedding
from app.database.supabase_client import get_supabase_admin
from app.face_recognition.detector import decode_base64_image
from app.face_recognition.tracker import DetectionInput, MultiFaceByteTracker
from app.models.domain import RecognitionState
from app.services.face_service import get_detector, get_embedder, get_recognition_thresholds

logger = logging.getLogger(__name__)


@dataclass
class ClassroomStudentState:
    student_id: str
    full_name: str
    roll_number: str
    admission_number: str
    face_registered: bool
    status: str = "pending"              # present | absent | late | excused | pending
    recognition_state: str = "pending"   # recognized | uncertain | pending
    confidence: float = 0.0
    votes: int = 0
    track_id: Optional[int] = None
    last_detected_at: Optional[str] = None
    verification_method: str = "manual"


@dataclass
class ClassroomSession:
    session_id: str
    class_id: str
    section_id: str
    subject_id: Optional[str]
    teacher_profile_id: str
    active: bool = True
    started_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    stopped_at: Optional[str] = None
    frames_processed: int = 0
    last_frame_faces: int = 0
    last_error: Optional[str] = None
    threshold_high: float = 0.68
    threshold_low: float = 0.50
    min_confirm_frames: int = 2
    tracker: MultiFaceByteTracker = field(default_factory=MultiFaceByteTracker)
    gallery: Dict[str, List[List[float]]] = field(default_factory=dict)
    students: Dict[str, ClassroomStudentState] = field(default_factory=dict)
    lock: threading.Lock = field(default_factory=threading.Lock)


_sessions_lock = threading.Lock()
_active_sessions: Dict[str, ClassroomSession] = {}


def start_classroom_session(
    session_id: str,
    class_id: str,
    section_id: str,
    teacher_profile_id: str,
    subject_id: Optional[str] = None,
    min_confirm_frames: int = 2,
) -> dict:
    db = get_supabase_admin()
    th_high, th_low = get_recognition_thresholds()

    # Load active roster for class/section
    stu_res = (
        db.table("students")
        .select("id, full_name, roll_number, admission_number, face_registered")
        .eq("class_id", class_id)
        .eq("section_id", section_id)
        .eq("is_active", True)
        .order("roll_number")
        .execute()
    )
    roster = stu_res.data or []
    students_map: Dict[str, ClassroomStudentState] = {
        s["id"]: ClassroomStudentState(
            student_id=s["id"],
            full_name=s["full_name"],
            roll_number=s["roll_number"],
            admission_number=s["admission_number"],
            face_registered=bool(s.get("face_registered")),
        )
        for s in roster
    }

    # Pre-load existing attendance statuses so duplicates are never overwritten
    rec_res = (
        db.table("attendance_records")
        .select("student_id, status, verification_method, confidence_score")
        .eq("session_id", session_id)
        .execute()
    )
    for r in rec_res.data or []:
        st = students_map.get(r["student_id"])
        if st and r["status"] != "pending":
            st.status = r["status"]
            st.verification_method = r.get("verification_method") or "manual"
            if r.get("confidence_score") is not None:
                st.confidence = float(r["confidence_score"])
            if r["status"] == "present":
                st.recognition_state = "recognized"

    # Load and decrypt gallery embeddings in RAM for this session only
    registered_ids = [sid for sid, st in students_map.items() if st.face_registered]
    gallery: Dict[str, List[List[float]]] = {}
    if registered_ids:
        emb_res = (
            db.table("face_embeddings")
            .select("student_id, embedding_encrypted")
            .in_("student_id", registered_ids)
            .execute()
        )
        for row in emb_res.data or []:
            try:
                gallery.setdefault(row["student_id"], []).append(decrypt_embedding(row["embedding_encrypted"]))
            except Exception as exc:
                logger.warning("Skipping undecryptable embedding for student %s: %s", row["student_id"], exc)

    cs = ClassroomSession(
        session_id=session_id,
        class_id=class_id,
        section_id=section_id,
        subject_id=subject_id,
        teacher_profile_id=teacher_profile_id,
        threshold_high=th_high,
        threshold_low=th_low,
        min_confirm_frames=max(1, min(5, min_confirm_frames)),
        tracker=MultiFaceByteTracker(min_confirm_frames=max(1, min(5, min_confirm_frames))),
        gallery=gallery,
        students=students_map,
    )

    with _sessions_lock:
        _active_sessions[session_id] = cs

    return build_session_snapshot(cs)


def get_classroom_session(session_id: str) -> Optional[ClassroomSession]:
    with _sessions_lock:
        return _active_sessions.get(session_id)


def stop_classroom_session(session_id: str) -> Optional[dict]:
    with _sessions_lock:
        cs = _active_sessions.get(session_id)
    if not cs:
        return None
    with cs.lock:
        cs.active = False
        cs.stopped_at = datetime.now(timezone.utc).isoformat()
        # Clear decrypted embeddings from RAM immediately on stop
        cs.gallery.clear()
        return build_session_snapshot(cs)


def process_classroom_frame(session_id: str, image_base64: str) -> dict:
    cs = get_classroom_session(session_id)
    if not cs:
        raise KeyError("Classroom recognition session not found or not started.")
    if not cs.active:
        return build_session_snapshot(cs)

    detector = get_detector()
    embedder = get_embedder()

    image = decode_base64_image(image_base64)
    detected_faces = detector.detect_faces_with_landmarks(image)

    det_inputs: List[DetectionInput] = []
    for bbox, raw_face in detected_faces:
        det_score = float(raw_face[14]) if raw_face is not None and len(raw_face) >= 15 else 0.90
        aligned = detector.crop_and_align(image, bbox, raw_face=raw_face, output_size=(112, 112))
        emb = embedder.generate_embedding(image, raw_face=raw_face, aligned_face_bgr=aligned)
        matched_id, conf, state, _ = embedder.match_embeddings(
            probe_embeddings=[emb],
            gallery=cs.gallery,
            threshold_high=cs.threshold_high,
            threshold_low=cs.threshold_low,
        )
        det_inputs.append(
            DetectionInput(
                bbox=bbox,
                det_score=det_score,
                embedding=emb,
                matched_student_id=matched_id,
                match_confidence=conf,
                match_state=state.value,
            )
        )

    now_iso = datetime.now(timezone.utc).isoformat()
    active_tracks_summary = []

    with cs.lock:
        cs.frames_processed += 1
        cs.last_frame_faces = len(detected_faces)
        active_tracks = cs.tracker.update(det_inputs)

        for tr in active_tracks:
            label = "Unknown"
            box_state = "unknown"
            conf = 0.0

            if tr.confirmed_student_id and tr.confirmed_student_id in cs.students:
                st = cs.students[tr.confirmed_student_id]
                label = f"{st.full_name} ({st.roll_number})"
                box_state = "recognized"
                conf = tr.confirmed_confidence
                st.last_detected_at = now_iso
                st.track_id = tr.track_id
                st.votes = max(st.votes, tr.identity_votes.get(st.student_id, 0))
                st.confidence = max(st.confidence, conf)
                # Mark present ONLY once (duplicate prevention) and never overwrite manual statuses
                if st.status == "pending":
                    st.status = "present"
                    st.recognition_state = "recognized"
                    st.verification_method = "face_auto"
            elif tr.uncertain_student_id and tr.uncertain_student_id in cs.students:
                st = cs.students[tr.uncertain_student_id]
                label = f"? {st.full_name}"
                box_state = "uncertain"
                conf = tr.uncertain_confidence
                st.last_detected_at = now_iso
                st.track_id = tr.track_id
                if st.status == "pending":
                    st.recognition_state = "uncertain"
                    st.confidence = max(st.confidence, conf)

            x, y, w, h = tr.bbox
            active_tracks_summary.append(
                {
                    "track_id": tr.track_id,
                    "bbox": [x, y, w, h],
                    "label": label,
                    "state": box_state,
                    "confidence": round(conf, 4),
                    "votes": tr.hits,
                }
            )

        snap = build_session_snapshot(cs)
        snap["detected_tracks"] = active_tracks_summary
        snap["frame_size"] = [int(image.shape[1]), int(image.shape[0])]
        return snap


def build_session_snapshot(cs: ClassroomSession) -> dict:
    student_list = list(cs.students.values())
    total = len(student_list)
    recognized = sum(1 for s in student_list if s.recognition_state == "recognized" and s.status == "present")
    uncertain = sum(1 for s in student_list if s.recognition_state == "uncertain" and s.status == "pending")
    pending = sum(1 for s in student_list if s.status == "pending")
    emb = get_embedder()
    det = get_detector()

    return {
        "session_id": cs.session_id,
        "class_id": cs.class_id,
        "section_id": cs.section_id,
        "subject_id": cs.subject_id,
        "active": cs.active,
        "started_at": cs.started_at,
        "stopped_at": cs.stopped_at,
        "frames_processed": cs.frames_processed,
        "last_frame_faces": cs.last_frame_faces,
        "thresholds": {"high": cs.threshold_high, "low": cs.threshold_low},
        "min_confirm_frames": cs.min_confirm_frames,
        "engine": {
            "detector": det.detector_name,
            "embedder": emb.model_name,
            "is_fallback": emb.is_fallback,
            "tracker": "ByteTrack-style IoU+Cosine",
        },
        "counts": {
            "total": total,
            "recognized": recognized,
            "uncertain": uncertain,
            "pending": pending,
            "completion_pct": round(((total - pending) / total) * 100, 1) if total > 0 else 0.0,
        },
        "students": [
            {
                "student_id": s.student_id,
                "full_name": s.full_name,
                "roll_number": s.roll_number,
                "admission_number": s.admission_number,
                "face_registered": s.face_registered,
                "status": s.status,
                "recognition_state": s.recognition_state,
                "confidence": round(s.confidence, 4),
                "votes": s.votes,
                "track_id": s.track_id,
                "last_detected_at": s.last_detected_at,
                "verification_method": s.verification_method,
            }
            for s in student_list
        ],
    }
