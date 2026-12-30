CREATE TABLE IF NOT EXISTS admin_warnings (
  report TEXT PRIMARY KEY REFERENCES feedback(id) ON DELETE CASCADE,
  post TEXT NOT NULL UNIQUE,
  recipient TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL, state TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS warning_history ON admin_warnings(recipient,at);
CREATE TABLE IF NOT EXISTS push_bursts (
  device TEXT REFERENCES push_devices(device) ON DELETE CASCADE,
  kind TEXT NOT NULL, event TEXT NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY(device,kind,event)
);
