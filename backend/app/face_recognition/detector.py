import base64
import logging
import os
from dataclasses import dataclass, field
from typing import List, Optional, Tuple

import cv2
import numpy as np

from app.core.config import get_settings

logger = logging.getLogger(__name__)


@dataclass
class FaceQualityResult:
    valid: bool
    face_count: int
    blur_score: float
    brightness: float
    face_area_ratio: float
    issues: List[str] = field(default_factory=list)
    bbox: Optional[Tuple[int, int, int, int]] = None  # x, y, w, h
    quality_score: float = 0.0
    raw_face: Optional[np.ndarray] = None  # 15-element YuNet row for SFace alignCrop


def decode_base64_image(data: str) -> np.ndarray:
    """Decode a base64 image string (with or without data URL prefix) into a BGR numpy array."""
    if "," in data and data.strip().startswith("data:"):
        data = data.split(",", 1)[1]
    raw = base64.b64decode(data)
    arr = np.frombuffer(raw, dtype=np.uint8)
    image = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Invalid image data; could not decode image.")
    return image


def encode_image_jpeg(image: np.ndarray, quality: int = 90) -> bytes:
    ok, buf = cv2.imencode(".jpg", image, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        raise ValueError("Failed to encode image as JPEG.")
    return buf.tobytes()


class FaceDetector:
    """
    OpenCV YuNet DNN face detector (compatible with OpenCV 4.x and 5.x)
    with image quality checks and 5-landmark face alignment support.
    """

    def __init__(self) -> None:
        settings = get_settings()
        self.detector_name = "unavailable"
        self._yunet = None
        self._cascade = None

        yunet_path = os.path.join(settings.models_dir, "face_detection_yunet_2023mar.onnx")
        if os.path.exists(yunet_path) and hasattr(cv2, "FaceDetectorYN"):
            try:
                self._yunet = cv2.FaceDetectorYN.create(
                    yunet_path,
                    "",
                    (320, 320),
                    score_threshold=0.7,
                    nms_threshold=0.3,
                    top_k=50,
                )
                self.detector_name = "opencv-yunet-2023mar"
                logger.info("Loaded YuNet ONNX face detector from %s", yunet_path)
            except Exception as exc:
                logger.error("Failed to load YuNet ONNX model (%s): %s", yunet_path, exc)

        # Fallback to Haar cascade ONLY if running on OpenCV 4.x where CascadeClassifier exists
        if self._yunet is None and hasattr(cv2, "CascadeClassifier"):
            cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
            clf = cv2.CascadeClassifier(cascade_path)
            if not clf.empty():
                self._cascade = clf
                self.detector_name = "opencv-haar-fallback"
                logger.warning("YuNet ONNX not found; using Haar cascade fallback.")

        if self._yunet is None and self._cascade is None:
            logger.error(
                "No face detector available! Place face_detection_yunet_2023mar.onnx in %s.",
                os.path.abspath(settings.models_dir),
            )

    def detect_faces_with_landmarks(
        self, image: np.ndarray
    ) -> List[Tuple[Tuple[int, int, int, int], Optional[np.ndarray]]]:
        """Return list of (bbox, raw_yunet_row) sorted largest face first."""
        img_h, img_w = image.shape[:2]

        if self._yunet is not None:
            self._yunet.setInputSize((img_w, img_h))
            _, faces = self._yunet.detect(image)
            if faces is None or len(faces) == 0:
                return []
            results = []
            for row in faces:
                x, y, w, h = int(row[0]), int(row[1]), int(row[2]), int(row[3])
                x = max(0, x)
                y = max(0, y)
                w = max(1, min(w, img_w - x))
                h = max(1, min(h, img_h - y))
                results.append(((x, y, w, h), row.copy()))
            results.sort(key=lambda item: item[0][2] * item[0][3], reverse=True)
            return results

        if self._cascade is not None:
            gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
            gray = cv2.equalizeHist(gray)
            min_dim = max(60, int(min(img_h, img_w) * 0.12))
            faces = self._cascade.detectMultiScale(
                gray,
                scaleFactor=1.1,
                minNeighbors=5,
                minSize=(min_dim, min_dim),
                flags=cv2.CASCADE_SCALE_IMAGE,
            )
            if len(faces) == 0:
                return []
            results = [((int(x), int(y), int(w), int(h)), None) for (x, y, w, h) in faces]
            results.sort(key=lambda item: item[0][2] * item[0][3], reverse=True)
            return results

        raise RuntimeError(
            "Face detector model is not loaded. Ensure backend/models/face_detection_yunet_2023mar.onnx exists."
        )

    def detect_faces(self, image: np.ndarray) -> List[Tuple[int, int, int, int]]:
        return [bbox for (bbox, _) in self.detect_faces_with_landmarks(image)]

    def assess_quality(
        self,
        image: np.ndarray,
        require_single_face: bool = True,
        min_blur: Optional[float] = None,
        min_brightness: Optional[float] = None,
        max_brightness: Optional[float] = None,
    ) -> FaceQualityResult:
        settings = get_settings()
        min_blur = min_blur if min_blur is not None else settings.face_min_blur_score
        min_brightness = min_brightness if min_brightness is not None else settings.face_min_brightness
        max_brightness = max_brightness if max_brightness is not None else settings.face_max_brightness

        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        blur_score = float(cv2.Laplacian(gray, cv2.CV_64F).var())
        brightness = float(np.mean(gray))
        detected = self.detect_faces_with_landmarks(image)
        issues: List[str] = []

        if brightness < min_brightness:
            issues.append(f"Lighting is too dark (brightness {brightness:.1f}). Increase lighting.")
        elif brightness > max_brightness:
            issues.append(f"Image is overexposed (brightness {brightness:.1f}). Reduce glare.")

        if len(detected) == 0:
            issues.append("No face detected. Ensure your face is clearly visible and centered.")
            return FaceQualityResult(
                valid=False,
                face_count=0,
                blur_score=round(blur_score, 2),
                brightness=round(brightness, 2),
                face_area_ratio=0.0,
                issues=issues,
                quality_score=0.0,
            )

        if require_single_face and len(detected) > 1:
            issues.append(f"Multiple faces detected ({len(detected)}). Please capture only one student at a time.")

        (x, y, w, h), raw_face = detected[0]
        img_area = max(1, image.shape[0] * image.shape[1])
        face_area_ratio = float((w * h) / img_area)

        if face_area_ratio < 0.04:
            issues.append("Face is too far from the camera. Move closer.")
        if blur_score < min_blur:
            issues.append(f"Image is blurry (sharpness {blur_score:.1f} < {min_blur:.1f}). Hold steady.")

        sharp_norm = min(1.0, blur_score / max(1.0, min_blur * 3.0))
        bright_center = 1.0 - abs(brightness - 130.0) / 130.0
        bright_norm = max(0.0, min(1.0, bright_center))
        size_norm = min(1.0, face_area_ratio / 0.20)
        q_score = round(0.45 * sharp_norm + 0.30 * bright_norm + 0.25 * size_norm, 3)

        return FaceQualityResult(
            valid=len(issues) == 0,
            face_count=len(detected),
            blur_score=round(blur_score, 2),
            brightness=round(brightness, 2),
            face_area_ratio=round(face_area_ratio, 4),
            issues=issues,
            bbox=(x, y, w, h),
            quality_score=q_score,
            raw_face=raw_face,
        )

    def crop_and_align(
        self,
        image: np.ndarray,
        bbox: Tuple[int, int, int, int],
        raw_face: Optional[np.ndarray] = None,
        output_size: Tuple[int, int] = (112, 112),
    ) -> np.ndarray:
        """Crop face with margin and apply CLAHE normalization when raw landmark alignCrop is not used."""
        x, y, w, h = bbox
        img_h, img_w = image.shape[:2]
        pad_x = int(w * 0.15)
        pad_y = int(h * 0.18)
        x1 = max(0, x - pad_x)
        y1 = max(0, y - pad_y)
        x2 = min(img_w, x + w + pad_x)
        y2 = min(img_h, y + h + pad_y)
        crop = image[y1:y2, x1:x2]
        resized = cv2.resize(crop, output_size, interpolation=cv2.INTER_AREA)

        lab = cv2.cvtColor(resized, cv2.COLOR_BGR2LAB)
        l_ch, a_ch, b_ch = cv2.split(lab)
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        l_ch = clahe.apply(l_ch)
        return cv2.cvtColor(cv2.merge((l_ch, a_ch, b_ch)), cv2.COLOR_LAB2BGR)
