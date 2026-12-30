CREATE TABLE IF NOT EXISTS admin_hours (
  hour INTEGER NOT NULL, account TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  PRIMARY KEY(hour,account)
);
CREATE TABLE IF NOT EXISTS admin_daily (
  day TEXT PRIMARY KEY, active INTEGER NOT NULL, registrations INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS admin_visits_account ON admin_visits(account,host,room,seen);
