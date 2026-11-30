CREATE TABLE IF NOT EXISTS matches (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL DEFAULT '',
  video_filename TEXT NOT NULL,
  p1_name TEXT NOT NULL DEFAULT 'Player 1',
  p2_name TEXT NOT NULL DEFAULT 'Player 2',
  p1_score INTEGER,
  p2_score INTEGER,
  max_break INTEGER,
  fouls INTEGER,
  duration DOUBLE PRECISION,
  result_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shots (
  id BIGSERIAL PRIMARY KEY,
  match_id BIGINT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  time DOUBLE PRECISION,
  frame INTEGER,
  player TEXT,
  potted TEXT,
  points INTEGER,
  foul BOOLEAN,
  confidence TEXT
);

CREATE INDEX IF NOT EXISTS shots_match_id_idx ON shots(match_id);
