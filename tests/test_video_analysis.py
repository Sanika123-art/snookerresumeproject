from pathlib import Path

import numpy as np

from cv.analyze_video import analyze_video
from test_clips.create_functional_demo import PERSPECTIVE_CORNERS


def test_functional_demo_clip_produces_scores_shots_and_foul():
    clip_path = Path(__file__).parents[1] / "test_clips" / "functional_demo.avi"
    result = analyze_video(str(clip_path), None, "Alex", "Jamie")

    assert result["status"] == "success"
    assert result["video"]["good_frame_ratio"] == 1.0
    assert result["summary"]["total_shots"] == 4
    assert result["summary"]["total_pots"] == 2
    assert result["summary"]["fouls"] == 1
    assert result["players"]["p1"] == {"name": "Alex", "score": 1}
    assert result["players"]["p2"] == {"name": "Jamie", "score": 5}
    assert [shot["potted"] for shot in result["shots"]] == ["red", "none", "blue", "none"]
    assert result["shots"][-1]["foul"] is True
    first_frame_colors = {ball["color"] for ball in result["ball_positions"][0]["balls"]}
    assert {"red", "brown"}.issubset(first_frame_colors)
    assert "orange" not in first_frame_colors


def test_perspective_demo_requires_and_uses_table_corners():
    clip_path = Path(__file__).parents[1] / "test_clips" / "functional_demo_perspective.avi"
    result = analyze_video(str(clip_path), PERSPECTIVE_CORNERS, "Alex", "Jamie")

    assert result["calibration"]["used"] is True
    assert result["summary"]["total_shots"] == 4
    assert result["summary"]["fouls"] == 1
    assert result["players"]["p1"]["score"] == 1
    assert result["players"]["p2"]["score"] == 5


def test_small_calibration_click_offsets_keep_red_ball_detected():
    clip_path = Path(__file__).parents[1] / "test_clips" / "functional_demo.avi"
    clicked_corners = np.float32([
        [35.75, 22.83], [1243.89, 22.83],
        [1243.89, 694.53], [35.75, 694.53],
    ])
    result = analyze_video(str(clip_path), clicked_corners, "Alex", "Jamie")

    first_frame_colors = {ball["color"] for ball in result["ball_positions"][0]["balls"]}
    assert "red" in first_frame_colors
    assert "brown" in first_frame_colors
    assert "orange" not in first_frame_colors
