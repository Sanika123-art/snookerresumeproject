const express = require("express");

function createMatchesRouter(pool) {
  const router = express.Router();

  router.use("/api/matches", (req, res, next) => {
    if (!process.env.DATABASE_URL) {
      return res.status(503).json({ error: "Database unavailable", details: "DATABASE_URL is not configured" });
    }
    next();
  });

  router.get("/api/matches", async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        "SELECT id, title, video_filename, p1_name, p2_name, p1_score, p2_score, max_break, fouls, duration, created_at FROM matches ORDER BY created_at DESC"
      );
      res.json(rows);
    } catch (error) {
      next(error);
    }
  });

  router.get("/api/matches/:id", async (req, res, next) => {
    try {
      const matchResult = await pool.query(
        "SELECT * FROM matches WHERE id = $1",
        [req.params.id]
      );
      if (!matchResult.rows.length) {
        return res.status(404).json({ error: "Match not found" });
      }

      const shotsResult = await pool.query(
        "SELECT id, time, frame, player, potted, points, foul, confidence FROM shots WHERE match_id = $1 ORDER BY time NULLS LAST, id",
        [req.params.id]
      );
      res.json({ ...matchResult.rows[0], shots: shotsResult.rows });
    } catch (error) {
      next(error);
    }
  });

  router.delete("/api/matches/:id", async (req, res, next) => {
    try {
      const result = await pool.query(
        "DELETE FROM matches WHERE id = $1 RETURNING id",
        [req.params.id]
      );
      if (!result.rows.length) {
        return res.status(404).json({ error: "Match not found" });
      }
      res.json({ deleted: true, id: result.rows[0].id });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

module.exports = createMatchesRouter;
