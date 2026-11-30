# Snooker Video Analysis

A resume-quality full-stack project that takes a snooker match video and uses
Python/OpenCV for ball detection, tracking, shot analysis, and score
estimation. It combines React, Express, PostgreSQL, and computer vision.

## Problem

Manual scoring and match analysis is slow. This project provides an upload
workflow and a computer-vision pipeline that reports detected balls, shots,
and match statistics.

## Architecture

```mermaid
flowchart LR
    A[React frontend] --> B[Express API]
    B --> C[Multer upload]
    C --> D[Python OpenCV analyzer]
    D --> E[JSON result]
    E --> B
    B --> F[PostgreSQL]
```

The React frontend runs on Vite. The original plain HTML interface is retained
in `legacy-frontend/`.

## Folder structure

```text
frontend/       React and Vite frontend
legacy-frontend/ Original plain HTML/CSS/JavaScript UI
api/            Express server and uploaded videos
cv/             Python OpenCV analyzer and dependencies
docs/           Documentation assets
evaluation/     Ground-truth clips and evaluation output
```

## Windows setup

Prerequisites:

- Node.js 18 or newer
- Python 3.10 or newer
- OpenCV-compatible video codecs
- FFmpeg with the `libx264` encoder, available on `PATH` for browser playback of annotated videos

Install dependencies:

```powershell
cd api
npm install
cd ..\cv
python -m pip install -r requirements.txt
cd ..
copy .env.example .env
```

Start the API:

```powershell
cd api
npm run dev
```

Open `http://localhost:5001`.

Start the React frontend in a second terminal:

```powershell
cd frontend
copy .env.example .env
npm install
npm run dev
```

Open `http://localhost:5173`. Set `VITE_USE_MOCK=false` to use the live API.
The API converts annotated videos to browser-compatible H.264 on first playback
and caches the converted file beside the original.

Upload one of the allowed formats: MP4, MOV, AVI, or WEBM.

## API

### POST /api/upload

Accepts multipart field `video`.

Example:

```powershell
curl.exe -F "video=@C:\path\match.mp4" http://localhost:5001/api/upload
```

The endpoint runs the Python analyzer and returns the analyzer JSON with the
uploaded filename.

Other endpoints:

- `GET /api/matches`
- `GET /api/matches/:id`
- `DELETE /api/matches/:id`
- `GET /api/frame?video=<uploaded-filename>`
- `GET /api/evaluation`
- `POST /api/matches/:id/reanalyze` with four table corners as `corners`

## PostgreSQL setup

Copy `.env.example` to `.env`, then set `DATABASE_URL` to a valid local
PostgreSQL connection string.

```powershell
createdb snooker_analysis
psql -d snooker_analysis -f api\db\schema.sql
cd api
npm run dev
```

The API applies `api/db/schema.sql` automatically when `DATABASE_URL` is
configured. Database endpoints return HTTP 503 when PostgreSQL is unavailable.

## Limitations

- Detection depends on fixed HSV colour thresholds and clean table visibility.
- Small and occluded balls may not be detected reliably.
- Scores and events are approximate until the real shot/pot tracking pipeline
  is implemented.
- Side-camera footage may require calibration.
- Shot and pot events require clean, measurable cue-ball and pocket behavior.
- Misses and no-ball-hit events may remain low-confidence until collision
  and pocket tracking are improved.
- This phase uses HSV thresholds rather than learned object detection.
- Calibration, camera quality, lighting, and occlusion affect accuracy.

## CV tests

```powershell
python -m pip install -r cv\requirements.txt
npm run test:cv
```

The tests cover legal pots, missed shots, cue-ball fouls, break accumulation,
and unknown-pot confidence handling.

## Functional demo clip

Upload `test_clips\functional_demo.avi` to exercise ball detection, shot
tracking, scoring, missed shots, fouls, and annotated-video output. It is a
synthetic, deterministic test clip, not real match footage. Regenerate it with:

```powershell
python test_clips\create_functional_demo.py
```

The expected analysis is 4 shots, a 1-5 score, and 1 foul.
For the calibration workflow, generate and upload the perspective version:

```powershell
python test_clips\create_functional_demo.py --perspective
```

## End-to-end workflow

1. Start PostgreSQL, the API (`cd api; npm run dev`), and the frontend
   (`cd frontend; npm run dev`).
2. Open `http://localhost:5173`, select a video, enter player names, and choose
   **Analyze match**. Wait for processing to finish.
3. Review the annotated video, estimated scores, and ball detections in
   **Match Analysis**. Use **Shot Timeline** and **Player Stats** to inspect
   detected events and score progression.
4. Open **History** and choose **Calibrate** beside the match you want to
   correct. Click the table cushion corners in top-left, top-right,
   bottom-right, bottom-left order. Select **Apply corners & re-analyze** and
   keep the page open until it returns to Match Analysis.
5. Match Analysis confirms when perspective correction was applied. Revisit
   **Shot Timeline**, **Player Stats**, **History**, and **Report** for the
   updated saved result.
6. **Report** summarizes the current analysis and known limitations. Accuracy
   metrics appear only when manually verified ground truth is available. Add
   labels to `evaluation\ground_truth.json`, then run:

   ```powershell
   python evaluation\run_eval.py
   ```

The provided ground-truth file is a template, so the report correctly says
accuracy has not been measured until real labels are supplied. Synthetic demo
clips are useful for checking the workflow, but their results are not a
substitute for evaluating real match footage.

## Screenshots

Screenshot placeholders should be added to `docs/screenshots/` after a local
frontend run.

## Future work

- YOLOv8-based ball detection
- ByteTrack-style persistent tracking
- Full snooker rules engine
- Background job queue
- Docker deployment
