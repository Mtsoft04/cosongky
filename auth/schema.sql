CREATE TABLE IF NOT EXISTS songky_users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE,
  name text NOT NULL,
  password_hash text,
  google_subject text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (password_hash IS NOT NULL OR google_subject IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS songky_registrations (
  token_hash text PRIMARY KEY,
  email text NOT NULL,
  name text NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS songky_registrations_email_idx
  ON songky_registrations (email, created_at);

CREATE TABLE IF NOT EXISTS songky_sessions (
  token_hash text PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES songky_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS songky_oauth_requests (
  state_hash text PRIMARY KEY,
  nonce text NOT NULL,
  verifier text NOT NULL,
  expires_at timestamptz NOT NULL
);

ALTER TABLE songky_oauth_requests ADD COLUMN IF NOT EXISTS session_hash text;
