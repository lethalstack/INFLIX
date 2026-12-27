CREATE TABLE IF NOT EXISTS world_post_reminders (
  post TEXT PRIMARY KEY REFERENCES world_posts(id) ON DELETE CASCADE
);
