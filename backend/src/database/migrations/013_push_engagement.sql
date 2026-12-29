CREATE TABLE IF NOT EXISTS push_engagement_history (
  account TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  period TEXT NOT NULL CHECK(period IN ('daytime','evening')),
  queued INTEGER NOT NULL,
  PRIMARY KEY(account, day, period)
);

CREATE INDEX IF NOT EXISTS push_engagement_recent
ON push_engagement_history(account, queued);

CREATE TABLE IF NOT EXISTS push_engagement_preferences (
  account TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1))
);