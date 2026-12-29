ALTER TABLE world_messages ADD COLUMN reactions TEXT NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS world_message_hidden (
  user TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  message TEXT NOT NULL REFERENCES world_messages(id) ON DELETE CASCADE,
  PRIMARY KEY(user,message)
);
CREATE INDEX IF NOT EXISTS world_hidden_message ON world_message_hidden(message);
