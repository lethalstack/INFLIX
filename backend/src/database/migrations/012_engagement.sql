CREATE TABLE IF NOT EXISTS email_preferences (
  user TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK(category IN ('posts','invites','friends','digest','promotions')),
  since INTEGER NOT NULL,
  stop_token TEXT NOT NULL UNIQUE,
  PRIMARY KEY(user,category)
);
CREATE TABLE IF NOT EXISTS email_jobs (
  id TEXT PRIMARY KEY,
  user TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  event TEXT NOT NULL,
  created INTEGER NOT NULL,
  due INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'pending',
  accepted INTEGER,
  provider_id TEXT,
  UNIQUE(user,event)
);
CREATE UNIQUE INDEX IF NOT EXISTS email_pending ON email_jobs(user) WHERE state='pending';
CREATE INDEX IF NOT EXISTS email_due ON email_jobs(state,due);
CREATE INDEX IF NOT EXISTS email_history ON email_jobs(user,accepted);
CREATE TABLE IF NOT EXISTS email_suppressions (
  user TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  recorded INTEGER NOT NULL
);
