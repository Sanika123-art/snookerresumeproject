const express = require("express");
const multer = require("multer");
const cors = require("cors");
const dotenv = require("dotenv");
const { execFile } = require("child_process");
const { promisify } = require("util");
const path = require("path");
const fs = require("fs");

dotenv.config({ path: path.join(__dirname, "../.env") });

const execFileAsync = promisify(execFile);
const { pool, initializeDatabase } = require("./db");
const createMatchesRouter = require("./routes/matches");

const app = express();
const PORT = Number(process.env.PORT || 5001);
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 500);
const uploadsDir = path.join(__dirname, "uploads");
const pythonScript = path.join(__dirname, "../cv/analyze_video.py");
const frameScript = path.join(__dirname, "../cv/extract_frame.py");
const evaluationResultsPath = path.join(__dirname, "../evaluation/results.json");
const allowedOrigins = (process.env.CORS_ORIGIN || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const browserVideoConversions = new Map();

async function transcodeVideoForBrowser(inputPath, outputPath) {
  const temporaryPath = `${outputPath}.tmp.mp4`;
  try {
    await execFileAsync("ffmpeg", [
      "-nostdin",
      "-hide_banner",
      "-loglevel", "error",
      "-y",
      "-i", inputPath,
      "-map", "0:v:0",
      "-an",
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", "23",
      "-pix_fmt", "yuv420p",
      "-movflags", "+faststart",
      temporaryPath
    ], { timeout: 30 * 60 * 1000, maxBuffer: 10 * 1024 * 1024 });
    await fs.promises.rename(temporaryPath, outputPath);
  } catch (error) {
    let cleanupDetails = "";
    try {
      await fs.promises.rm(temporaryPath, { force: true });
    } catch (cleanupError) {
      cleanupDetails = ` Temporary-file cleanup failed: ${cleanupError.message}`;
    }

    const details = error.code === "ENOENT"
      ? "FFmpeg was not found. Install FFmpeg with the libx264 encoder and ensure it is on PATH."
      : String(error.stderr || error.message).trim().slice(-2000);
    const conversionError = new Error("Unable to convert the annotated video to browser-compatible H.264.");
    conversionError.status = 503;
    conversionError.details = `${details}${cleanupDetails}`;
    throw conversionError;
  }
}

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes("*")) {
      callback(null, true);
    } else {
      callback(new Error("Origin is not allowed by CORS"));
    }
  }
}));
app.use(express.json());

app.get("/api/evaluation", (req, res, next) => {
  fs.readFile(evaluationResultsPath, "utf8", (error, contents) => {
    if (error) {
      if (error.code === "ENOENT") return res.json({ rows: [], available: false });
      return next(error);
    }

    try {
      const rows = JSON.parse(contents);
      if (!Array.isArray(rows)) {
        return res.status(500).json({ error: "Evaluation results must be a JSON array" });
      }
      res.json({ rows, available: true });
    } catch (parseError) {
      res.status(500).json({ error: "Evaluation results contain invalid JSON", details: parseError.message });
    }
  });
});

app.get("/uploads/:filename", async (req, res, next) => {
  const filename = path.basename(req.params.filename);
  if (!filename.startsWith("detected-") ||
      !filename.toLowerCase().endsWith(".mp4") ||
      filename.toLowerCase().endsWith("-browser.mp4")) {
    return next();
  }

  const inputPath = path.join(uploadsDir, filename);
  if (!fs.existsSync(inputPath)) return next();

  const browserPath = path.join(uploadsDir, `${filename.slice(0, -4)}-browser.mp4`);
  try {
    if (!fs.existsSync(browserPath)) {
      let conversion = browserVideoConversions.get(browserPath);
      if (!conversion) {
        conversion = transcodeVideoForBrowser(inputPath, browserPath)
          .finally(() => browserVideoConversions.delete(browserPath));
        browserVideoConversions.set(browserPath, conversion);
      }
      await conversion;
    }
    return res.sendFile(browserPath);
  } catch (error) {
    return next(error);
  }
});

app.use("/uploads", express.static(uploadsDir));

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => cb(null, Date.now() + "-" + file.originalname)
});

const allowedExtensions = new Set([".mp4", ".mov", ".avi", ".webm"]);
const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
  fileFilter(req, file, cb) {
    const extension = path.extname(file.originalname).toLowerCase();
    if (!allowedExtensions.has(extension)) {
      cb(new multer.MulterError("LIMIT_UNEXPECTED_FILE", "video"));
      return;
    }
    cb(null, true);
  }
});

function parseCorners(rawCorners) {
  if (!rawCorners) return null;
  let corners = rawCorners;
  try {
    if (typeof rawCorners === "string") corners = JSON.parse(rawCorners);
  } catch {
    return null;
  }
  if (!Array.isArray(corners) || corners.length !== 4) return null;
  if (!corners.every((point) =>
    Array.isArray(point) &&
    point.length === 2 &&
    point.every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate))
  )) return null;
  const turns = corners.map((point, index) => {
    const next = corners[(index + 1) % corners.length];
    const afterNext = corners[(index + 2) % corners.length];
    return (next[0] - point[0]) * (afterNext[1] - next[1]) -
      (next[1] - point[1]) * (afterNext[0] - next[0]);
  });
  if (!turns.every((turn) => turn > 0)) return null;
  return corners;
}

app.get("/api/frame", (req, res) => {
  const filename = path.basename(req.query.video || "");
  if (!filename) return res.status(400).json({ error: "video query is required" });

  const videoPath = path.join(uploadsDir, filename);
  if (!fs.existsSync(videoPath)) return res.status(404).json({ error: "Video not found" });

  execFile("python", [frameScript, videoPath], { timeout: 60 * 1000, maxBuffer: 20 * 1024 * 1024 }, (error, stdout, stderr) => {
    if (error) {
      return res.status(500).json({ error: "Frame extraction failed", details: stderr || error.message });
    }
    try {
      res.json(JSON.parse(stdout));
    } catch (parseError) {
      res.status(500).json({ error: "Frame extractor returned invalid JSON", details: parseError.message });
    }
  });
});

app.post("/api/upload", upload.single("video"), async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: "No video uploaded" });
  if (!process.env.DATABASE_URL) {
    return res.status(503).json({
      error: "Database unavailable",
      details: "DATABASE_URL is not configured"
    });
  }

  const videoPath = path.join(uploadsDir, req.file.filename);
  const p1Name = String(req.body.p1_name || "Player 1").trim().slice(0, 100);
  const p2Name = String(req.body.p2_name || "Player 2").trim().slice(0, 100);
  const title = String(req.body.title || req.file.originalname).trim().slice(0, 200);
  const corners = parseCorners(req.body.corners);
  const args = [
    pythonScript,
    videoPath,
    "--p1-name",
    p1Name,
    "--p2-name",
    p2Name,
  ];
  if (corners) args.push("--corners", JSON.stringify(corners));
  const annotatedFilename = `detected-${req.file.filename.replace(/\.[^.]+$/, "")}.mp4`;
  const annotatedPath = path.join(uploadsDir, annotatedFilename);
  args.push("--output", annotatedPath);

  execFile("python", args, { timeout: 30 * 60 * 1000, maxBuffer: 10 * 1024 * 1024 }, async (error, stdout, stderr) => {
    if (error) {
      return res.status(500).json({ error: "Python video analysis failed", details: stderr || error.message });
    }

    try {
      const result = JSON.parse(stdout);
      if (result.status === "error") {
        return res.status(422).json({
          error: "Video analysis could not process this file",
          details: result.limitations?.join("; ") || "Check that the video is valid and uses a supported codec"
        });
      }
      const annotatedVideo = fs.existsSync(annotatedPath) ? annotatedFilename : null;
      result.annotated_video = annotatedVideo;
      const p1Score = result.players?.p1?.score ?? null;
      const p2Score = result.players?.p2?.score ?? null;
      const maxBreak = result.summary?.max_break ?? null;
      const fouls = result.summary?.fouls ?? null;
      const duration = result.video?.duration ?? null;

      const matchResult = await pool.query(
        `INSERT INTO matches
          (title, video_filename, p1_name, p2_name, p1_score, p2_score, max_break, fouls, duration, result_json)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING id`,
        [title, req.file.filename, p1Name, p2Name, p1Score, p2Score, maxBreak, fouls, duration, result]
      );
      const matchId = matchResult.rows[0].id;
      const shots = Array.isArray(result.shots) ? result.shots : [];

      for (const shot of shots) {
        await pool.query(
          `INSERT INTO shots (match_id, time, frame, player, potted, points, foul, confidence)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [matchId, shot.time ?? null, shot.frame ?? null, shot.player ?? null,
           shot.potted ?? null, shot.points ?? null, shot.foul ?? null, shot.confidence ?? null]
        );
      }

      res.status(201).json({
        message: "Video uploaded and analyzed successfully",
        match_id: matchId,
        video: req.file.filename,
        annotated_video: annotatedVideo,
        analysis: result
      });
    } catch (parseOrDatabaseError) {
      if (parseOrDatabaseError instanceof SyntaxError) {
        console.error("Invalid Python JSON:", stdout);
        return res.status(500).json({ error: "Python returned invalid JSON", details: parseOrDatabaseError.message });
      }
      next(parseOrDatabaseError);
    }
  });
});

app.post("/api/matches/:id/reanalyze", async (req, res, next) => {
  if (!process.env.DATABASE_URL) {
    return res.status(503).json({
      error: "Database unavailable",
      details: "DATABASE_URL is not configured"
    });
  }

  const corners = parseCorners(req.body.corners);
  if (!corners) {
    return res.status(400).json({ error: "Exactly four valid table corners are required" });
  }

  try {
    const matchResult = await pool.query(
      "SELECT id, video_filename, p1_name, p2_name FROM matches WHERE id = $1",
      [req.params.id]
    );
    if (!matchResult.rows.length) {
      return res.status(404).json({ error: "Match not found" });
    }

    const match = matchResult.rows[0];
    const videoPath = path.join(uploadsDir, path.basename(match.video_filename));
    if (!fs.existsSync(videoPath)) {
      return res.status(404).json({ error: "Uploaded source video not found" });
    }

    const annotatedFilename = `detected-calibrated-${Date.now()}-${path.basename(match.video_filename).replace(/\.[^.]+$/, "")}.mp4`;
    const annotatedPath = path.join(uploadsDir, annotatedFilename);
    const args = [
      pythonScript,
      videoPath,
      "--p1-name",
      match.p1_name,
      "--p2-name",
      match.p2_name,
      "--corners",
      JSON.stringify(corners),
      "--output",
      annotatedPath
    ];

    execFile("python", args, { timeout: 30 * 60 * 1000, maxBuffer: 10 * 1024 * 1024 }, async (error, stdout, stderr) => {
      if (error) {
        return res.status(500).json({ error: "Python video analysis failed", details: stderr || error.message });
      }

      try {
        const result = JSON.parse(stdout);
        if (result.status === "error") {
          return res.status(422).json({
            error: "Video analysis could not process this file",
            details: result.limitations?.join("; ") || "Check that the video is valid and uses a supported codec"
          });
        }

        const annotatedVideo = fs.existsSync(annotatedPath) ? annotatedFilename : null;
        result.annotated_video = annotatedVideo;
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const updated = await client.query(
            `UPDATE matches
             SET p1_score = $1, p2_score = $2, max_break = $3, fouls = $4,
                 duration = $5, result_json = $6
             WHERE id = $7
             RETURNING id`,
            [
              result.players?.p1?.score ?? null,
              result.players?.p2?.score ?? null,
              result.summary?.max_break ?? null,
              result.summary?.fouls ?? null,
              result.video?.duration ?? null,
              result,
              req.params.id
            ]
          );
          if (!updated.rows.length) {
            const notFound = new Error("Match not found");
            notFound.status = 404;
            throw notFound;
          }

          await client.query("DELETE FROM shots WHERE match_id = $1", [req.params.id]);
          for (const shot of Array.isArray(result.shots) ? result.shots : []) {
            await client.query(
              `INSERT INTO shots (match_id, time, frame, player, potted, points, foul, confidence)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
              [req.params.id, shot.time ?? null, shot.frame ?? null, shot.player ?? null,
               shot.potted ?? null, shot.points ?? null, shot.foul ?? null, shot.confidence ?? null]
            );
          }
          await client.query("COMMIT");
        } catch (databaseError) {
          await client.query("ROLLBACK");
          throw databaseError;
        } finally {
          client.release();
        }

        res.json({
          message: "Match re-analyzed with table calibration",
          match_id: req.params.id,
          video: match.video_filename,
          annotated_video: annotatedVideo,
          analysis: result
        });
      } catch (analysisError) {
        if (analysisError instanceof SyntaxError) {
          return res.status(500).json({ error: "Python returned invalid JSON", details: analysisError.message });
        }
        next(analysisError);
      }
    });
  } catch (error) {
    next(error);
  }
});

app.use(createMatchesRouter(pool));

app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ error: `Video exceeds the ${MAX_UPLOAD_MB} MB upload limit` });
    }
    if (error.code === "LIMIT_UNEXPECTED_FILE") {
      return res.status(400).json({ error: "Only mp4, mov, avi, and webm videos are allowed" });
    }
  }
  if (error.code === "ECONNREFUSED" || error.code === "3D000" || error.code === "28P01") {
    return res.status(503).json({ error: "Database unavailable", details: error.message });
  }
  console.error(error);
  res.status(error.status || 500).json({ error: error.message || "Internal server error", details: error.details });
});

initializeDatabase()
  .then(() => {
    app.listen(PORT, () => console.log(`Server running at http://localhost:${PORT}`));
  })
  .catch((error) => {
    console.error(`Database initialization failed: ${error.message}`);
    app.listen(PORT, () => console.log(`Server running at http://localhost:${PORT} (database unavailable)`));
  });
