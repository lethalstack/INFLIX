CREATE TABLE IF NOT EXISTS push_devices (
 endpoint TEXT PRIMARY KEY,
 device TEXT NOT NULL UNIQUE,
 subscription TEXT NOT NULL,
 session TEXT,
 room_key TEXT,
 updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS push_room ON push_devices(room_key);
CREATE INDEX IF NOT EXISTS push_session ON push_devices(session);
CREATE TABLE IF NOT EXISTS push_jobs (
 id INTEGER PRIMARY KEY,
 device TEXT NOT NULL,
 event TEXT NOT NULL,
 payload TEXT NOT NULL,
 due INTEGER NOT NULL,
 expires INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0,
 UNIQUE(device,event)
);
CREATE INDEX IF NOT EXISTS push_due ON push_jobs(due);
