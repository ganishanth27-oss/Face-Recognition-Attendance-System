"""
Pure-NumPy ByteTrack-style multi-face tracker for classroom video streams.

Key properties:
- Two-stage association (high-confidence detections first, then low-confidence).
- Combined IoU + cosine appearance similarity cost matrix to prevent identity switching.
- Multi-frame confirmation vote buffer: a student is only promoted to 'recognized'
  after consistent recognition across >= `min_confirm_frames` frames.
- Once a track locks a student identity at high confidence, it resists switching.
- Stale tracks expire cleanly when students leave the frame.
"""
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Dict, List, Optional, Tuple

import numpy as np


def _iou(box_a: Tuple[int, int, int, int], box_b: Tuple[int, int, int, int]) -> float:
    ax, ay, aw, ah = box_a
    bx, by, bw, bh = box_b
    ax2, ay2 = ax + aw, ay + ah
    bx2, by2 = bx + bw, by + bh

    ix1 = max(ax, bx)
    iy1 = max(ay, by)
    ix2 = min(ax2, bx2)
    iy2 = min(ay2, by2)
    iw = max(0, ix2 - ix1)
    ih = max(0, iy2 - iy1)
    inter = iw * ih
    if inter == 0:
        return 0.0
    union = aw * ah + bw * bh - inter
    return float(inter / max(1, union))


def _cosine(a: Optional[List[float]], b: Optional[List[float]]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    va = np.asarray(a, dtype=np.float32)
    vb = np.asarray(b, dtype=np.float32)
    denom = float(np.linalg.norm(va) * np.linalg.norm(vb))
    if denom < 1e-10:
        return 0.0
    return float(np.clip(np.dot(va, vb) / denom, -1.0, 1.0))


@dataclass
class DetectionInput:
    bbox: Tuple[int, int, int, int]
    det_score: float
    embedding: List[float]
    matched_student_id: Optional[str] = None
    match_confidence: float = 0.0
    match_state: str = "not_recognized"  # recognized | needs_verification | not_recognized


@dataclass
class FaceTrack:
    track_id: int
    bbox: Tuple[int, int, int, int]
    embedding: List[float]
    hits: int = 1
    age: int = 0
    lost_frames: int = 0
    last_seen: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    # student_id -> count of high/medium votes
    identity_votes: Counter = field(default_factory=Counter)
    confidence_history: Dict[str, List[float]] = field(default_factory=dict)
    confirmed_student_id: Optional[str] = None
    confirmed_confidence: float = 0.0
    uncertain_student_id: Optional[str] = None
    uncertain_confidence: float = 0.0


class MultiFaceByteTracker:
    def __init__(
        self,
        high_det_thresh: float = 0.65,
        low_det_thresh: float = 0.35,
        match_iou_thresh: float = 0.25,
        max_lost_frames: int = 15,
        min_confirm_frames: int = 2,
    ) -> None:
        self.high_det_thresh = high_det_thresh
        self.low_det_thresh = low_det_thresh
        self.match_iou_thresh = match_iou_thresh
        self.max_lost_frames = max_lost_frames
        self.min_confirm_frames = min_confirm_frames
        self._next_id = 1
        self.tracks: Dict[int, FaceTrack] = {}

    def _associate(
        self,
        track_ids: List[int],
        dets: List[DetectionInput],
    ) -> Tuple[List[Tuple[int, int]], List[int], List[int]]:
        """Greedy highest-score association combining IoU and cosine appearance similarity."""
        if not track_ids or not dets:
            return [], list(track_ids), list(range(len(dets)))

        pairs: List[Tuple[float, int, int]] = []
        for tid in track_ids:
            tr = self.tracks[tid]
            for di, det in enumerate(dets):
                iou = _iou(tr.bbox, det.bbox)
                sim = _cosine(tr.embedding, det.embedding)
                # Combined score resists identity switches when faces cross paths
                if iou >= self.match_iou_thresh or sim >= 0.60:
                    score = 0.55 * iou + 0.45 * max(0.0, sim)
                    pairs.append((score, tid, di))

        pairs.sort(key=lambda x: x[0], reverse=True)
        matched_tracks = set()
        matched_dets = set()
        matches: List[Tuple[int, int]] = []

        for score, tid, di in pairs:
            if score < 0.25:
                break
            if tid in matched_tracks or di in matched_dets:
                continue
            matched_tracks.add(tid)
            matched_dets.add(di)
            matches.append((tid, di))

        unmatched_tracks = [tid for tid in track_ids if tid not in matched_tracks]
        unmatched_dets = [di for di in range(len(dets)) if di not in matched_dets]
        return matches, unmatched_tracks, unmatched_dets

    def _update_track(self, tr: FaceTrack, det: DetectionInput) -> None:
        tr.bbox = det.bbox
        tr.hits += 1
        tr.lost_frames = 0
        tr.last_seen = datetime.now(timezone.utc).isoformat()
        # Exponential moving average keeps track embedding smooth
        if det.embedding and len(det.embedding) == len(tr.embedding):
            ema = 0.7 * np.asarray(tr.embedding, dtype=np.float32) + 0.3 * np.asarray(det.embedding, dtype=np.float32)
            norm = float(np.linalg.norm(ema))
            if norm > 1e-10:
                tr.embedding = [float(x) for x in (ema / norm)]

        if det.matched_student_id:
            sid = det.matched_student_id
            tr.confidence_history.setdefault(sid, []).append(det.match_confidence)
            if det.match_state == "recognized":
                tr.identity_votes[sid] += 1
            elif det.match_state == "needs_verification":
                # Half-weight voting handled via separate uncertain tracker
                tr.uncertain_student_id = sid
                tr.uncertain_confidence = max(tr.uncertain_confidence, det.match_confidence)

            # Promote to confirmed identity after consistent multi-frame votes
            if tr.confirmed_student_id is None and tr.identity_votes:
                top_sid, top_votes = tr.identity_votes.most_common(1)[0]
                if top_votes >= self.min_confirm_frames:
                    tr.confirmed_student_id = top_sid
                    scores = tr.confidence_history.get(top_sid, [det.match_confidence])
                    tr.confirmed_confidence = round(float(np.mean(scores)), 4)

    def update(self, detections: List[DetectionInput]) -> List[FaceTrack]:
        for tr in self.tracks.values():
            tr.age += 1
            tr.lost_frames += 1

        high_dets = [d for d in detections if d.det_score >= self.high_det_thresh]
        low_dets = [d for d in detections if self.low_det_thresh <= d.det_score < self.high_det_thresh]

        all_track_ids = list(self.tracks.keys())
        # Stage 1: match high-confidence detections to existing tracks
        matches_1, unmatched_tracks_1, unmatched_high = self._associate(all_track_ids, high_dets)
        for tid, di in matches_1:
            self._update_track(self.tracks[tid], high_dets[di])

        # Stage 2 (ByteTrack): match remaining tracks to low-confidence detections
        matches_2, _unmatched_tracks_2, _ = self._associate(unmatched_tracks_1, low_dets)
        for tid, di in matches_2:
            self._update_track(self.tracks[tid], low_dets[di])

        # Spawn new tracks for unmatched high-confidence detections
        for di in unmatched_high:
            det = high_dets[di]
            tid = self._next_id
            self._next_id += 1
            tr = FaceTrack(track_id=tid, bbox=det.bbox, embedding=list(det.embedding))
            if det.matched_student_id:
                tr.confidence_history[det.matched_student_id] = [det.match_confidence]
                if det.match_state == "recognized":
                    tr.identity_votes[det.matched_student_id] += 1
                    if self.min_confirm_frames <= 1:
                        tr.confirmed_student_id = det.matched_student_id
                        tr.confirmed_confidence = round(det.match_confidence, 4)
                elif det.match_state == "needs_verification":
                    tr.uncertain_student_id = det.matched_student_id
                    tr.uncertain_confidence = round(det.match_confidence, 4)
            self.tracks[tid] = tr

        # Prune expired tracks
        expired = [tid for tid, tr in self.tracks.items() if tr.lost_frames > self.max_lost_frames]
        for tid in expired:
            del self.tracks[tid]

        return [tr for tr in self.tracks.values() if tr.lost_frames == 0]
