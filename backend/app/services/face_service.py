import logging
import time
from typing import Dict, List, Optional

import numpy as np
from fastapi import HTTPException, status

from app.core.config import get_settings
from app.core.security import decrypt_embedding, encrypt_embedding
from app.database.supabase_client import get_supabase_admin
from app.face_recognition.detector import (
    FaceDetector,
    decode_base64_image,
    encode_image_jpeg,
)
from app.face_recognition.embedder import FaceEmbedder
from app.models.domain import RecognitionState
from app.schemas.face import FaceSampleInput

logger = logging.getLogger(__name__)

_detector: Optional[FaceDetector] = None
_embedder: Optional[FaceEmbedder] = None


def get_detector() -> FaceDetector:
    global _detector
    if _detector is None:
        _detector = FaceDetector()
    return _detector


def get_embedder() -> FaceEmbedder:
    global _embedder
    if _embedder is None:
        _embedder = FaceEmbedder()
    return _embedder


def get_recognition_thresholds() -> tuple[float, float]:
    """Read configurable recognition thresholds from system_settings, fallback to env."""
    settings = get_settings()
    th_high = settings.face_recognition_threshold_high
    th_low = settings.face_recognition_threshold_low
    try:
        db = get_supabase_admin()
        res = (
            db.table("system_settings")
            .select("key, value")
            .in_("key", ["recognition_threshold_high", "recognition_threshold_low"])
            .execute()
        )
        for row in res.data or []:
            if row["key"] == "recognition_threshold_high":
                th_high = float(row["value"])
            elif row["key"] == "recognition_threshold_low":
                th_low = float(row["value"])
    except Exception:
        pass
    return th_high, th_low


def inspect_face_image(image_base64: str) -> dict:
    image = decode_base64_image(image_base64)
    q = get_detector().assess_quality(image, require_single_face=True)
    return {
        "valid": q.valid,
        "face_count": q.face_count,
        "blur_score": q.blur_score,
        "brightness": q.brightness,
        "face_area_ratio": q.face_area_ratio,
        "quality_score": q.quality_score,
        "issues": q.issues,
        "bbox": list(q.bbox) if q.bbox else None,
        "model_name": get_embedder().model_name,
        "detector_name": get_detector().detector_name,
        "is_fallback": get_embedder().is_fallback,
    }


def upload_photo_to_storage(student_id: str, angle_label: str, image_bytes: bytes) -> Optional[str]:
    settings = get_settings()
    db = get_supabase_admin()
    safe_angle = "".join(c for c in angle_label.lower() if c.isalnum() or c in "-_") or "sample"
    path = f"{student_id}/{safe_angle}_{int(time.time() * 1000)}.jpg"
    try:
        db.storage.from_(settings.face_storage_bucket).upload(
            path=path,
            file=image_bytes,
            file_options={"content-type": "image/jpeg", "upsert": "true"},
        )
        return path
    except Exception as exc:
        logger.warning("Failed to upload photo to Supabase Storage (%s): %s", path, exc)
        return None


def get_signed_photo_url(photo_path: Optional[str], expires_in: int = 3600) -> Optional[str]:
    if not photo_path:
        return None
    settings = get_settings()
    try:
        db = get_supabase_admin()
        res = db.storage.from_(settings.face_storage_bucket).create_signed_url(photo_path, expires_in)
        if isinstance(res, dict):
            return res.get("signedURL") or res.get("signedUrl")
        return None
    except Exception:
        return None


def register_student_face(
    student_id: str,
    samples: List[FaceSampleInput],
    actor_profile_id: str,
    replace_existing: bool = False,
) -> dict:
    db = get_supabase_admin()
    detector = get_detector()
    embedder = get_embedder()

    student_res = db.table("students").select("*").eq("id", student_id).limit(1).execute()
    if not student_res.data:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found.")

    processed_samples = []
    rejected_samples = []

    for idx, sample in enumerate(samples):
        try:
            image = decode_base64_image(sample.image_base64)
            quality = detector.assess_quality(image, require_single_face=True)
            if not quality.valid or quality.bbox is None:
                rejected_samples.append(
                    {
                        "index": idx,
                        "angle_label": sample.angle_label,
                        "issues": quality.issues,
                    }
                )
                continue

            aligned = detector.crop_and_align(image, quality.bbox, raw_face=quality.raw_face, output_size=(112, 112))
            embedding = embedder.generate_embedding(image, raw_face=quality.raw_face, aligned_face_bgr=aligned)
            jpeg_bytes = encode_image_jpeg(image, quality=88)
            storage_path = upload_photo_to_storage(student_id, sample.angle_label, jpeg_bytes)

            processed_samples.append(
                {
                    "angle_label": sample.angle_label,
                    "embedding": embedding,
                    "quality_score": quality.quality_score,
                    "storage_path": storage_path,
                }
            )
        except Exception as exc:
            rejected_samples.append(
                {"index": idx, "angle_label": sample.angle_label, "issues": [str(exc)]}
            )

    if not processed_samples:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "message": "No valid face samples could be registered. Please improve lighting and framing.",
                "rejected_samples": rejected_samples,
            },
        )

    # Create or update face_profile
    existing_fp = (
        db.table("face_profiles").select("*").eq("student_id", student_id).limit(1).execute()
    )
    avg_quality = round(float(np.mean([s["quality_score"] for s in processed_samples])), 3)

    if existing_fp.data:
        face_profile_id = existing_fp.data[0]["id"]
        if replace_existing:
            db.table("face_embeddings").delete().eq("face_profile_id", face_profile_id).execute()
            total_count = len(processed_samples)
        else:
            cnt_res = (
                db.table("face_embeddings")
                .select("id", count="exact")
                .eq("face_profile_id", face_profile_id)
                .execute()
            )
            total_count = (cnt_res.count or 0) + len(processed_samples)

        db.table("face_profiles").update(
            {
                "model_name": embedder.model_name,
                "model_version": embedder.model_version,
                "sample_count": total_count,
                "quality_score": avg_quality,
                "updated_by": actor_profile_id,
                "is_active": True,
            }
        ).eq("id", face_profile_id).execute()
    else:
        fp_insert = (
            db.table("face_profiles")
            .insert(
                {
                    "student_id": student_id,
                    "model_name": embedder.model_name,
                    "model_version": embedder.model_version,
                    "sample_count": len(processed_samples),
                    "quality_score": avg_quality,
                    "registered_by": actor_profile_id,
                    "updated_by": actor_profile_id,
                }
            )
            .execute()
        )
        face_profile_id = fp_insert.data[0]["id"]

    # Insert encrypted embeddings
    rows = [
        {
            "face_profile_id": face_profile_id,
            "student_id": student_id,
            "angle_label": s["angle_label"],
            "embedding_encrypted": encrypt_embedding(s["embedding"]),
            "embedding_dim": len(s["embedding"]),
            "quality_score": s["quality_score"],
            "image_storage_path": s["storage_path"],
            "created_by": actor_profile_id,
        }
        for s in processed_samples
    ]
    db.table("face_embeddings").insert(rows).execute()

    # Update student summary record
    primary_photo = next((s["storage_path"] for s in processed_samples if s["storage_path"]), None)
    student_update: dict = {"face_registered": True, "updated_by": actor_profile_id}
    if primary_photo:
        student_update["photo_path"] = primary_photo
    db.table("students").update(student_update).eq("id", student_id).execute()

    return {
        "face_profile_id": face_profile_id,
        "student_id": student_id,
        "registered_count": len(processed_samples),
        "rejected_count": len(rejected_samples),
        "rejected_samples": rejected_samples,
        "average_quality": avg_quality,
        "model_name": embedder.model_name,
    }


def recognize_faces_in_class(
    class_id: str,
    section_id: str,
    images_base64: List[str],
) -> dict:
    db = get_supabase_admin()
    detector = get_detector()
    embedder = get_embedder()
    th_high, th_low = get_recognition_thresholds()

    # 1. Extract probe embeddings from provided frames
    probe_embeddings: List[List[float]] = []
    frame_issues: List[str] = []
    for b64 in images_base64:
        try:
            image = decode_base64_image(b64)
            quality = detector.assess_quality(image, require_single_face=True)
            if not quality.valid or quality.bbox is None:
                frame_issues.extend(quality.issues)
                continue
            aligned = detector.crop_and_align(image, quality.bbox, raw_face=quality.raw_face, output_size=(112, 112))
            probe_embeddings.append(embedder.generate_embedding(image, raw_face=quality.raw_face, aligned_face_bgr=aligned))
        except Exception as exc:
            frame_issues.append(str(exc))

    if not probe_embeddings:
        return {
            "state": RecognitionState.NOT_RECOGNIZED.value,
            "matched_student": None,
            "confidence": 0.0,
            "candidates": [],
            "message": "No clear face detected in the captured frame(s).",
            "issues": list(dict.fromkeys(frame_issues)),
            "thresholds": {"high": th_high, "low": th_low},
        }

    # 2. Fetch active students in class + section
    students_res = (
        db.table("students")
        .select("id, full_name, roll_number, admission_number, photo_path, face_registered")
        .eq("class_id", class_id)
        .eq("section_id", section_id)
        .eq("is_active", True)
        .eq("face_registered", True)
        .execute()
    )
    student_map = {s["id"]: s for s in (students_res.data or [])}
    if not student_map:
        return {
            "state": RecognitionState.NOT_RECOGNIZED.value,
            "matched_student": None,
            "confidence": 0.0,
            "candidates": [],
            "message": "No registered student face profiles found for this class and section.",
            "issues": [],
            "thresholds": {"high": th_high, "low": th_low},
        }

    # 3. Load and decrypt reference embeddings
    emb_res = (
        db.table("face_embeddings")
        .select("student_id, embedding_encrypted")
        .in_("student_id", list(student_map.keys()))
        .execute()
    )
    gallery: Dict[str, List[List[float]]] = {}
    for row in emb_res.data or []:
        sid = row["student_id"]
        try:
            vec = decrypt_embedding(row["embedding_encrypted"])
            gallery.setdefault(sid, []).append(vec)
        except Exception as exc:
            logger.warning("Failed to decrypt embedding for student %s: %s", sid, exc)

    matched_id, score, state, candidates = embedder.match_embeddings(
        probe_embeddings=probe_embeddings,
        gallery=gallery,
        threshold_high=th_high,
        threshold_low=th_low,
    )

    enriched_candidates = []
    for c in candidates:
        s = student_map.get(c["student_id"])
        if s:
            enriched_candidates.append(
                {
                    "student_id": s["id"],
                    "full_name": s["full_name"],
                    "roll_number": s["roll_number"],
                    "confidence": c["confidence"],
                }
            )

    matched_student = None
    if matched_id and matched_id in student_map:
        s = student_map[matched_id]
        matched_student = {
            "id": s["id"],
            "full_name": s["full_name"],
            "roll_number": s["roll_number"],
            "admission_number": s["admission_number"],
            "photo_url": get_signed_photo_url(s.get("photo_path")),
        }

    return {
        "state": state.value,
        "matched_student": matched_student,
        "confidence": score,
        "frames_used": len(probe_embeddings),
        "candidates": enriched_candidates,
        "issues": list(dict.fromkeys(frame_issues)),
        "thresholds": {"high": th_high, "low": th_low},
        "model_name": embedder.model_name,
    }
