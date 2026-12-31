import logging
import os
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np

from app.core.config import get_settings
from app.models.domain import RecognitionState

logger = logging.getLogger(__name__)


def l2_normalize(vec: np.ndarray) -> np.ndarray:
    norm = float(np.linalg.norm(vec))
    if norm < 1e-10:
        return vec
    return vec / norm


def cosine_similarity(a: List[float] | np.ndarray, b: List[float] | np.ndarray) -> float:
    va = np.asarray(a, dtype=np.float32)
    vb = np.asarray(b, dtype=np.float32)
    if va.shape != vb.shape or va.size == 0:
        return 0.0
    denom = float(np.linalg.norm(va) * np.linalg.norm(vb))
    if denom < 1e-10:
        return 0.0
    return float(np.clip(np.dot(va, vb) / denom, -1.0, 1.0))


class FaceEmbedder:
    """
    Generates normalized facial embedding vectors.
    Uses OpenCV SFace ONNX model (`models/face_recognition_sface_2021dec.onnx`)
    for real 128-D deep biometric embeddings.
    """

    def __init__(self) -> None:
        settings = get_settings()
        self.model_name = "opencv-descriptor-v1"
        self.model_version = "1.0"
        self.is_fallback = True
        self._sface = None

        sface_path = os.path.join(settings.models_dir, "face_recognition_sface_2021dec.onnx")
        if os.path.exists(sface_path) and hasattr(cv2, "FaceRecognizerSF"):
            try:
                self._sface = cv2.FaceRecognizerSF.create(sface_path, "")
                self.model_name = "opencv-sface-onnx"
                self.model_version = "2021dec"
                self.is_fallback = False
                logger.info("Loaded SFace ONNX model from %s", sface_path)
            except Exception as exc:
                logger.warning("Failed to load SFace ONNX model (%s); using descriptor fallback.", exc)
        else:
            logger.warning(
                "SFace ONNX model NOT found at %s; using NON-BIOMETRIC descriptor fallback. "
                "Do not use fallback descriptor for production biometric recognition.",
                os.path.abspath(sface_path),
            )

    def generate_embedding(
        self,
        image_bgr: np.ndarray,
        raw_face: Optional[np.ndarray] = None,
        aligned_face_bgr: Optional[np.ndarray] = None,
    ) -> List[float]:
        if self._sface is not None:
            if raw_face is not None:
                # Proper 5-landmark SFace alignment from the original full image
                aligned = self._sface.alignCrop(image_bgr, raw_face)
            elif aligned_face_bgr is not None:
                aligned = cv2.resize(aligned_face_bgr, (112, 112))
            else:
                aligned = cv2.resize(image_bgr, (112, 112))
            feat = self._sface.feature(aligned).flatten().astype(np.float32)
            return [float(x) for x in l2_normalize(feat)]

        # Non-biometric fallback descriptor (256-D)
        src = aligned_face_bgr if aligned_face_bgr is not None else image_bgr
        gray = cv2.cvtColor(src, cv2.COLOR_BGR2GRAY)
        gray = cv2.resize(gray, (64, 64), interpolation=cv2.INTER_AREA).astype(np.float32)
        gray = (gray - gray.mean()) / (gray.std() + 1e-6)

        dct = cv2.dct(gray)[:10, :10].flatten()
        dct = l2_normalize(dct)

        gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
        gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
        mag, ang = cv2.cartToPolar(gx, gy, angleInDegrees=True)
        hist_parts: List[np.ndarray] = []
        cell = 16
        for r in range(0, 64, cell):
            for c in range(0, 64, cell):
                m_patch = mag[r : r + cell, c : c + cell]
                a_patch = ang[r : r + cell, c : c + cell] % 180.0
                h, _ = np.histogram(a_patch, bins=8, range=(0.0, 180.0), weights=m_patch)
                hist_parts.append(l2_normalize(h.astype(np.float32)))
        hog_vec = l2_normalize(np.concatenate(hist_parts))

        stats: List[float] = []
        for r in range(0, 64, 16):
            for c in range(0, 64, 16):
                stats.append(float(gray[r : r + 16, c : c + 16].mean()))
        for r in range(4, 52, 4):
            stats.append(float(gray[r : r + 4, :].mean()))
        stats_vec = l2_normalize(np.asarray(stats[:28], dtype=np.float32))

        combined = np.concatenate([dct * 0.45, hog_vec * 0.45, stats_vec * 0.10])
        return [float(round(x, 6)) for x in l2_normalize(combined)]

    def match_embeddings(
        self,
        probe_embeddings: List[List[float]],
        gallery: Dict[str, List[List[float]]],
        threshold_high: Optional[float] = None,
        threshold_low: Optional[float] = None,
    ) -> Tuple[Optional[str], float, RecognitionState, List[dict]]:
        settings = get_settings()
        th_high = threshold_high if threshold_high is not None else settings.face_recognition_threshold_high
        th_low = threshold_low if threshold_low is not None else settings.face_recognition_threshold_low

        if not probe_embeddings or not gallery:
            return None, 0.0, RecognitionState.NOT_RECOGNIZED, []

        candidates: List[dict] = []
        for student_id, ref_list in gallery.items():
            if not ref_list:
                continue
            frame_scores: List[float] = []
            for probe in probe_embeddings:
                sims = [cosine_similarity(probe, ref) for ref in ref_list]
                top_sims = sorted(sims, reverse=True)[: min(2, len(sims))]
                frame_scores.append(float(np.mean(top_sims)))
            score = float(np.mean(frame_scores))
            candidates.append({"student_id": student_id, "confidence": round(score, 4)})

        if not candidates:
            return None, 0.0, RecognitionState.NOT_RECOGNIZED, []

        candidates.sort(key=lambda c: c["confidence"], reverse=True)
        best = candidates[0]
        best_score = best["confidence"]

        margin = 1.0
        if len(candidates) > 1:
            margin = best_score - candidates[1]["confidence"]

        if best_score >= th_high and margin >= 0.04:
            state = RecognitionState.RECOGNIZED
            matched_id: Optional[str] = best["student_id"]
        elif best_score >= th_low:
            state = RecognitionState.NEEDS_VERIFICATION
            matched_id = best["student_id"]
        else:
            state = RecognitionState.NOT_RECOGNIZED
            matched_id = None

        return matched_id, best_score, state, candidates[:3]
