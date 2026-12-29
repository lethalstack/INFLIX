CREATE TABLE IF NOT EXISTS world_blocks (
 blocker TEXT REFERENCES auth_users(id) ON DELETE CASCADE,
 blocked TEXT REFERENCES auth_users(id) ON DELETE CASCADE,
 PRIMARY KEY(blocker,blocked), CHECK(blocker<>blocked)
);
CREATE TABLE IF NOT EXISTS private_owners (
 account TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
 room TEXT NOT NULL, participant TEXT NOT NULL, touched INTEGER NOT NULL,
 PRIMARY KEY(room,participant)
);
CREATE TABLE IF NOT EXISTS deletion_work (
 task TEXT PRIMARY KEY, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS world_terms (
 account TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
 accepted INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS world_suspensions (
 account TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
 imposed INTEGER NOT NULL
);
