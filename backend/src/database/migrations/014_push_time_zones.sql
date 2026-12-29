CREATE TABLE IF NOT EXISTS push_time_zones (
  device TEXT PRIMARY KEY REFERENCES push_devices(device) ON DELETE CASCADE,
  zone TEXT NOT NULL
);
