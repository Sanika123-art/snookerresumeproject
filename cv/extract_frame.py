import json
import sys

import cv2


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"status": "error", "message": "Video path is required"}))
        return

    video_path = sys.argv[1]
    capture = cv2.VideoCapture(video_path)
    if not capture.isOpened():
        print(json.dumps({"status": "error", "message": "Cannot open video"}))
        return

    for frame_index in range(0, 300):
        success, frame = capture.read()
        if not success:
            break
        hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
        green_mask = cv2.inRange(hsv, (35, 40, 40), (85, 255, 255))
        green_ratio = (green_mask > 0).sum() / green_mask.size
        if green_ratio >= 0.30:
            encode_ok, encoded = cv2.imencode(".jpg", frame)
            if encode_ok:
                import base64
                print(json.dumps({
                    "status": "success",
                    "frame": "data:image/jpeg;base64," + base64.b64encode(encoded).decode("ascii")
                }))
                capture.release()
                return

    capture.release()
    print(json.dumps({
        "status": "error",
        "message": "No full-table frame detected"
    }))


if __name__ == "__main__":
    main()
