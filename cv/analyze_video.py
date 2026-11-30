import argparse
import json
import sys
from collections import defaultdict
from math import hypot

import cv2
import numpy as np

if __package__:
    from .scoring import apply_shot
else:
    from scoring import apply_shot


TABLE_WIDTH = 1200
TABLE_HEIGHT = 600
SAMPLE_INTERVAL = 5
BALL_SAMPLE_INTERVAL = 0.2
SHOT_VELOCITY_THRESHOLD = 8.0
TRACK_DISTANCE = 80
TRACK_MISS_TOLERANCE = 12
MIN_BALL_AREA = 120
MAX_BALL_AREA = 4000
MIN_CIRCULARITY = 0.60

COLOR_RANGES = {
    "red": [(np.array([0, 100, 80]), np.array([10, 255, 255])), (np.array([170, 100, 80]), np.array([180, 255, 255]))],
    "yellow": [(np.array([20, 120, 140]), np.array([35, 255, 255]))],
    "green": [(np.array([45, 50, 40]), np.array([85, 255, 255]))],
    "brown": [(np.array([8, 90, 70]), np.array([18, 255, 220]))],
    "blue": [(np.array([95, 110, 100]), np.array([130, 255, 255]))],
    "pink": [(np.array([145, 60, 100]), np.array([170, 255, 255]))],
    "black": [(np.array([0, 0, 0]), np.array([180, 255, 60]))],
    "white": [(np.array([0, 0, 180]), np.array([180, 40, 255]))],
}

BALL_POINTS = {
    "red": 1, "yellow": 2, "green": 3, "brown": 4,
    "blue": 5, "pink": 6, "black": 7, "white": 0,
}

POCKETS = np.array([
    [40, 40], [600, 25], [1160, 40],
    [40, 560], [600, 575], [1160, 560],
], dtype=np.float32)

DETECTION_COLORS = {
    "red": (40, 40, 220),
    "yellow": (40, 220, 220),
    "green": (40, 180, 80),
    "brown": (70, 100, 160),
    "blue": (220, 120, 40),
    "pink": (220, 120, 180),
    "black": (30, 30, 30),
    "white": (240, 240, 240),
}


def parse_args():
    parser = argparse.ArgumentParser()
    parser.add_argument("video")
    parser.add_argument("--corners")
    parser.add_argument("--p1-name", default="Player 1")
    parser.add_argument("--p2-name", default="Player 2")
    parser.add_argument("--output")
    return parser.parse_args()


def parse_corners(raw):
    if not raw:
        return None
    try:
        corners = np.asarray(json.loads(raw), dtype=np.float32)
        if corners.shape == (4, 2):
            return corners
    except (json.JSONDecodeError, ValueError, TypeError):
        pass
    return None


def calibrate(frame, corners):
    """Apply homography only when four table corners were supplied."""
    if corners is None:
        h, w = frame.shape[:2]
        margin_x = int(w * 0.02)
        top = int(h * 0.04)
        bottom = int(h * 0.96)
        roi = np.zeros((h, w), dtype=np.uint8)
        cv2.rectangle(roi, (margin_x, top), (w - margin_x, bottom), 255, -1)
        resized = cv2.resize(frame, (TABLE_WIDTH, TABLE_HEIGHT))
        resized_roi = cv2.resize(roi, (TABLE_WIDTH, TABLE_HEIGHT))
        return resized, resized_roi, False

    destination = np.array([
        [0, 0], [TABLE_WIDTH - 1, 0],
        [TABLE_WIDTH - 1, TABLE_HEIGHT - 1], [0, TABLE_HEIGHT - 1],
    ], dtype=np.float32)
    transform = cv2.getPerspectiveTransform(corners, destination)
    warped = cv2.warpPerspective(frame, transform, (TABLE_WIDTH, TABLE_HEIGHT))
    mask = np.zeros((TABLE_HEIGHT, TABLE_WIDTH), dtype=np.uint8)
    cv2.rectangle(mask, (25, 25), (TABLE_WIDTH - 25, TABLE_HEIGHT - 25), 255, -1)
    return warped, mask, True


def get_green_ratio(frame):
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    mask = cv2.inRange(hsv, np.array([35, 40, 40]), np.array([85, 255, 255]))
    return float(np.count_nonzero(mask)) / max(mask.size, 1)


def detect_balls(frame, roi_mask):
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    hsv = cv2.GaussianBlur(hsv, (7, 7), 0)
    detections = []

    for color, ranges in COLOR_RANGES.items():
        mask = np.zeros(hsv.shape[:2], dtype=np.uint8)
        for low, high in ranges:
            mask = cv2.bitwise_or(mask, cv2.inRange(hsv, low, high))
        mask = cv2.bitwise_and(mask, roi_mask)

        kernel = np.ones((3, 3), np.uint8)
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel, iterations=2)
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)
        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

        for contour in contours:
            area = cv2.contourArea(contour)
            perimeter = cv2.arcLength(contour, True)
            if area <= MIN_BALL_AREA or area >= MAX_BALL_AREA or perimeter <= 0:
                continue
            circularity = 4 * np.pi * area / (perimeter ** 2)
            if circularity < MIN_CIRCULARITY:
                continue
            moments = cv2.moments(contour)
            if moments["m00"] == 0:
                continue
            x = int(moments["m10"] / moments["m00"])
            y = int(moments["m01"] / moments["m00"])
            radius = max(8, int(np.sqrt(area / np.pi)))
            detections.append({
                "color": color,
                "pos": (x, y),
                "radius": radius,
                "confidence": "high" if circularity > 0.78 else "medium",
            })
    return detections


def annotate_frame(frame, detections):
    annotated = frame.copy()
    for detection in detections:
        x, y = detection["pos"]
        radius = detection["radius"]
        color_bgr = DETECTION_COLORS.get(detection["color"], (255, 255, 255))
        cv2.rectangle(annotated, (x - radius, y - radius), (x + radius, y + radius), color_bgr, 2)
        cv2.putText(annotated, detection["color"], (x - radius, y - radius - 6),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.55, color_bgr, 2)
    return annotated


def map_detections_to_original(detections, frame_shape, inverse_transform=None):
    height, width = frame_shape[:2]
    scale_x = width / TABLE_WIDTH
    scale_y = height / TABLE_HEIGHT
    mapped = []

    for detection in detections:
        x, y = detection["pos"]
        radius = detection["radius"]
        if inverse_transform is None:
            original_x = x * scale_x
            original_y = y * scale_y
            original_radius = radius * max(scale_x, scale_y)
        else:
            points = np.array([[
                [x, y],
                [x + radius, y],
                [x, y + radius],
            ]], dtype=np.float32)
            original_points = cv2.perspectiveTransform(points, inverse_transform)[0]
            original_x, original_y = original_points[0]
            original_radius = max(
                hypot(*(original_points[1] - original_points[0])),
                hypot(*(original_points[2] - original_points[0])),
            )

        mapped_detection = detection.copy()
        mapped_detection["pos"] = (int(round(original_x)), int(round(original_y)))
        mapped_detection["radius"] = max(8, int(round(original_radius)))
        mapped.append(mapped_detection)
    return mapped


class BallTracker:
    def __init__(self):
        self.tracks = defaultdict(list)
        self.colors = {}
        self.last_seen = {}
        self.confidence = {}
        self.next_id = 0

    def update(self, detections, frame_index):
        matched_ids = set()
        for detection in detections:
            position = detection["pos"]
            candidates = []
            for track_id, last_position in self.last_seen.items():
                if track_id in matched_ids:
                    continue
                distance = hypot(position[0] - last_position[0], position[1] - last_position[1])
                if distance <= TRACK_DISTANCE:
                    color_match = self.colors.get(track_id) == detection["color"]
                    candidates.append((0 if color_match else 1, distance, track_id))
            if candidates:
                candidates.sort()
                track_id = candidates[0][2]
            else:
                self.next_id += 1
                track_id = self.next_id
                self.colors[track_id] = detection["color"]
            self.tracks[track_id].append((frame_index, position[0], position[1]))
            self.last_seen[track_id] = position
            self.confidence[track_id] = detection["confidence"]
            matched_ids.add(track_id)

        for track_id in list(self.last_seen):
            last_frame = self.tracks[track_id][-1][0]
            if frame_index - last_frame > TRACK_MISS_TOLERANCE:
                del self.last_seen[track_id]

    def snapshot(self, frame_index):
        balls = []
        for track_id, track in self.tracks.items():
            if not track or track[-1][0] != frame_index:
                continue
            _, x, y = track[-1]
            balls.append({
                "color": self.colors.get(track_id, "unknown"),
                "x": round(x / TABLE_WIDTH, 4),
                "y": round(y / TABLE_HEIGHT, 4),
            })
        return balls


def nearest_pocket(position, radius=85):
    for pocket_index, pocket in enumerate(POCKETS):
        if hypot(position[0] - pocket[0], position[1] - pocket[1]) <= radius:
            return pocket_index
    return None


def analyze_video(video_path, corners, p1_name, p2_name, output_path=None):
    capture = cv2.VideoCapture(video_path)
    if not capture.isOpened():
        return {
            "status": "error",
            "video": {"duration": 0.0, "fps": 0, "total_frames": 0, "analyzed_frames": 0, "good_frame_ratio": 0.0},
            "calibration": {"used": False, "corners": []},
            "players": {"p1": {"name": p1_name, "score": None}, "p2": {"name": p2_name, "score": None}},
            "summary": {"max_break": None, "fouls": None, "total_shots": 0, "total_pots": 0},
            "shots": [],
            "ball_positions": [],
            "limitations": ["Cannot open video"],
        }

    fps = float(capture.get(cv2.CAP_PROP_FPS) or 30.0)
    total_frames = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))
    duration = total_frames / fps if fps else 0.0
    tracker = BallTracker()
    good_frames = 0
    analyzed_frames = 0
    frame_qualities = []
    ball_positions = []
    shot_events = []
    active_shot = None
    match_state = {
        "scores": {"p1": 0, "p2": 0},
        "current_player": "p1",
        "current_break": 0,
        "break_by_player": {"p1": 0, "p2": 0},
        "fouls": 0,
    }
    frame_index = 0
    limitations = []
    writer = None
    last_detections = []
    if output_path:
        fourcc = cv2.VideoWriter_fourcc(*"mp4v")
        width = int(capture.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(capture.get(cv2.CAP_PROP_FRAME_HEIGHT))
        writer = cv2.VideoWriter(output_path, fourcc, fps, (width, height))
    inverse_transform = None
    if corners is not None:
        destination = np.array([
            [0, 0], [TABLE_WIDTH - 1, 0],
            [TABLE_WIDTH - 1, TABLE_HEIGHT - 1], [0, TABLE_HEIGHT - 1],
        ], dtype=np.float32)
        inverse_transform = cv2.getPerspectiveTransform(destination, corners)

    while True:
        success, frame = capture.read()
        if not success:
            break

        if frame_index % SAMPLE_INTERVAL != 0:
            if writer is not None:
                writer.write(annotate_frame(frame, last_detections))
            frame_index += 1
            continue

        analyzed_frames += 1
        warped, roi, calibration_used = calibrate(frame, corners)
        green_ratio = get_green_ratio(warped)
        if green_ratio < 0.30:
            frame_qualities.append(False)
            if writer is not None:
                writer.write(annotate_frame(frame, last_detections))
            frame_index += 1
            continue

        frame_qualities.append(True)
        good_frames += 1
        detections = detect_balls(warped, roi)
        tracker.update(detections, frame_index)

        if writer is not None:
            last_detections = map_detections_to_original(
                detections, frame.shape, inverse_transform
            )
            writer.write(annotate_frame(frame, last_detections))

        white_positions = [
            track[-1] for track_id, track in tracker.tracks.items()
            if tracker.colors.get(track_id) == "white" and track and track[-1][0] == frame_index
        ]
        white_velocity = 0.0
        if len(white_positions) == 1:
            track = next(track for track_id, track in tracker.tracks.items()
                         if tracker.colors.get(track_id) == "white" and track and track[-1][0] == frame_index)
            if len(track) >= 2:
                _, x1, y1 = track[-2]
                _, x2, y2 = track[-1]
                frame_gap = max(track[-1][0] - track[-2][0], 1)
                white_velocity = hypot(x2 - x1, y2 - y1) / frame_gap

        if active_shot is None and white_velocity > SHOT_VELOCITY_THRESHOLD:
            active_shot = {"start_frame": frame_index, "start_time": frame_index / fps,
                           "potted": [], "cue_potted": False}

        if active_shot is not None:
            for track_id, track in list(tracker.tracks.items()):
                if len(track) < 2 or track[-1][0] != frame_index:
                    continue
                color = tracker.colors.get(track_id)
                position = (track[-1][1], track[-1][2])
                previous = (track[-2][1], track[-2][2])
                if nearest_pocket(position) is not None:
                    if color == "white":
                        active_shot["cue_potted"] = True
                    elif color not in (None, "unknown") and nearest_pocket(previous, radius=150) is not None:
                        active_shot["potted"].append(color)

            all_still = white_velocity <= SHOT_VELOCITY_THRESHOLD
            if all_still and frame_index - active_shot["start_frame"] >= int(fps * 0.5):
                shot_player = match_state["current_player"]
                unique_pots = list(dict.fromkeys(active_shot["potted"]))
                potted = unique_pots[0] if len(unique_pots) == 1 else ("unknown" if unique_pots else "none")
                points = BALL_POINTS.get(potted, 0) if potted != "unknown" else 0
                cue_foul = active_shot["cue_potted"]
                foul = cue_foul or potted == "unknown" or (potted == "none" and not unique_pots)
                confidence = "high"
                if potted == "unknown" or cue_foul:
                    confidence = "low"
                elif len(unique_pots) > 1:
                    confidence = "low"

                event = apply_shot(match_state, potted, cue_foul, confidence)
                foul = event["foul"]
                points = event["points"]
                confidence = event["confidence"]
                legal_continue = not foul and potted not in ("none", "unknown")

                shot_events.append({
                    "id": len(shot_events) + 1,
                    "time": round(frame_index / fps, 2),
                    "frame": frame_index,
                    "player": shot_player,
                    "potted": potted,
                    "points": points if legal_continue else 0,
                    "foul": foul,
                    "confidence": confidence,
                })
                active_shot = None

        ball_positions.append({"t": round(frame_index / fps, 2), "balls": tracker.snapshot(frame_index)})

        frame_index += 1

    capture.release()
    if writer is not None:
        writer.release()

    if not frame_qualities:
        limitations.append("No frames met the full-table view threshold")
    good_frame_ratio = good_frames / analyzed_frames if analyzed_frames else 0.0
    if not calibration_used:
        limitations.append("Four table corners were not supplied; the fallback ROI was used")
    if good_frame_ratio < 0.5:
        limitations.append("Less than half of the analysed frames met the table-view threshold")

    max_break = max(match_state["break_by_player"].values(), default=None)
    total_pots = sum(1 for shot in shot_events if shot["potted"] not in ("none", "unknown") and not shot["foul"])

    return {
        "status": "success",
        "video": {
            "duration": round(duration, 2),
            "fps": int(fps),
            "total_frames": total_frames,
            "analyzed_frames": analyzed_frames,
            "good_frame_ratio": round(good_frame_ratio, 4),
        },
        "calibration": {
            "used": calibration_used,
            "corners": corners.tolist() if calibration_used and corners is not None else [],
        },
        "players": {
            "p1": {"name": p1_name, "score": match_state["scores"]["p1"]},
            "p2": {"name": p2_name, "score": match_state["scores"]["p2"]},
        },
        "summary": {
            "max_break": max_break,
            "fouls": match_state["fouls"],
            "total_shots": len(shot_events),
            "total_pots": total_pots,
        },
        "shots": shot_events,
        "ball_positions": ball_positions,
        "limitations": limitations,
    }


def main():
    args = parse_args()
    corners = parse_corners(args.corners)
    result = analyze_video(args.video, corners, args.p1_name, args.p2_name, args.output)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
