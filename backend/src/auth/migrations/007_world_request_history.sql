CREATE TABLE IF NOT EXISTS world_request_history_hidden (
  user TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  request TEXT NOT NULL REFERENCES world_requests(id) ON DELETE CASCADE,
  PRIMARY KEY(user,request)
);
