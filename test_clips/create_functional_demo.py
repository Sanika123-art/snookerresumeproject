import argparse
from pathlib import Path

import cv2
import numpy as np


WIDTH = 1280
HEIGHT = 720
FPS = 25
FRAME_COUNT = 300
TABLE_CORNERS = np.float32([[36, 24], [1244, 24], [1244, 696], [36, 696]])
PERSPECTIVE_CORNERS = np.float32([[155, 90], [1110, 130], [1210, 625], [75, 655]])

BALL_COLORS = {
    "white": (245, 245, 245),
    "red": (20, 20, 220),
    "yellow": (20, 220, 245),
    "brown": (25, 85, 145),
    "blue": (220, 80, 35),
    "pink": (210, 135, 205),
    "black": (10, 10, 10),
}


def interpolate(start, end, amount):
    return (
        round(start[0] + (end[0] - start[0]) * amount),
        round(start[1] + (end[1] - start[1]) * amount),
    )


def to_frame(position):
    return (
        round(position[0] * WIDTH / 1200),
        round(position[1] * HEIGHT / 600),
    )


def cue_position(frame_index):
    if 25 <= frame_index <= 50:
        return interpolate((300, 360), (550, 360), (frame_index - 25) / 25)
    if 76 <= frame_index <= 100:
        return interpolate((550, 360), (300, 360), (frame_index - 75) / 25)
    if 126 <= frame_index <= 150:
        return interpolate((300, 360), (550, 360), (frame_index - 125) / 25)
    if 176 <= frame_index <= 220:
        return interpolate((550, 360), (40, 40), (frame_index - 175) / 45)
    if frame_index > 220:
        return None
    return (300, 360) if frame_index < 25 else (550, 360)


def moving_ball_position(frame_index, start_frame, end_frame, start, end):
    if frame_index > end_frame:
        return None
    if frame_index < start_frame:
        return start
    return interpolate(start, end, (frame_index - start_frame) / (end_frame - start_frame))


def make_frame(frame_index):
    frame = np.full((HEIGHT, WIDTH, 3), (42, 55, 33), dtype=np.uint8)
    cv2.rectangle(frame, (22, 12), (1258, 708), (45, 70, 105), -1)
    cv2.rectangle(frame, (36, 24), (1244, 696), (30, 110, 38), -1)

    pockets = [(40, 40), (600, 25), (1160, 40), (40, 560), (600, 575), (1160, 560)]
    for pocket in pockets:
        cv2.circle(frame, to_frame(pocket), 25, (30, 75, 30), -1, cv2.LINE_AA)

    balls = [
        ("white", cue_position(frame_index)),
        ("red", moving_ball_position(frame_index, 0, 50, (600, 340), (600, 35))),
        ("blue", moving_ball_position(frame_index, 125, 150, (1050, 350), (1095, 545))),
        ("yellow", (800, 230)),
        ("brown", (850, 330)),
        ("pink", (700, 300)),
        ("black", (950, 420)),
    ]
    for color, position in balls:
        if position is not None:
            cv2.circle(frame, to_frame(position), 18, BALL_COLORS[color], -1, cv2.LINE_AA)
    return frame


def apply_perspective(frame):
    transform = cv2.getPerspectiveTransform(TABLE_CORNERS, PERSPECTIVE_CORNERS)
    return cv2.warpPerspective(
        frame,
        transform,
        (WIDTH, HEIGHT),
        borderValue=(24, 35, 29),
    )


def main():
    parser = argparse.ArgumentParser(description="Generate a synthetic snooker analysis test clip.")
    parser.add_argument("--output", help="Destination AVI path")
    parser.add_argument("--perspective", action="store_true", help="Distort the table to test calibration")
    args = parser.parse_args()
    default_name = "functional_demo_perspective.avi" if args.perspective else "functional_demo.avi"
    output = Path(args.output) if args.output else Path(__file__).with_name(default_name)
    output.parent.mkdir(parents=True, exist_ok=True)
    writer = cv2.VideoWriter(
        str(output),
        cv2.VideoWriter_fourcc(*"MJPG"),
        FPS,
        (WIDTH, HEIGHT),
    )
    if not writer.isOpened():
        raise RuntimeError(f"Could not create demo video at {output}")

    try:
        for frame_index in range(FRAME_COUNT):
            frame = make_frame(frame_index)
            writer.write(apply_perspective(frame) if args.perspective else frame)
    finally:
        writer.release()
    print(f"Created {output}")


if __name__ == "__main__":
    main()
