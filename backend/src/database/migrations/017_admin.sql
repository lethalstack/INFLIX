CREATE TABLE IF NOT EXISTS admin_owner (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), subject TEXT NOT NULL, last_step INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_sessions (
 digest TEXT PRIMARY KEY, subject TEXT NOT NULL, issued INTEGER NOT NULL, touched INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_audit (
 id INTEGER PRIMARY KEY, at INTEGER NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_activity (
 account TEXT REFERENCES auth_users(id) ON DELETE CASCADE, day TEXT NOT NULL, seen INTEGER NOT NULL,
 PRIMARY KEY(account,day)
);
CREATE INDEX IF NOT EXISTS admin_activity_time ON admin_activity(seen);
CREATE TABLE IF NOT EXISTS admin_rooms (
 id TEXT PRIMARY KEY, started INTEGER NOT NULL, last_seen INTEGER NOT NULL, watched INTEGER NOT NULL DEFAULT 0, platform TEXT NOT NULL DEFAULT 'Idle'
);
CREATE TABLE IF NOT EXISTS admin_visits (
 room TEXT REFERENCES admin_rooms(id) ON DELETE CASCADE, visitor TEXT NOT NULL, host INTEGER NOT NULL, seen INTEGER NOT NULL,
 account TEXT REFERENCES auth_users(id) ON DELETE SET NULL, PRIMARY KEY(room,visitor)
);
CREATE INDEX IF NOT EXISTS admin_visits_time ON admin_visits(seen);
CREATE TABLE IF NOT EXISTS admin_counts (
 day TEXT NOT NULL, metric TEXT NOT NULL, total INTEGER NOT NULL, PRIMARY KEY(day,metric)
);
CREATE TABLE IF NOT EXISTS admin_health (
 service TEXT PRIMARY KEY, status TEXT NOT NULL, checked INTEGER NOT NULL
);
