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

CREATE TABLE IF NOT EXISTS songky_rooms (
  code text PRIMARY KEY CHECK (code ~ '^[A-F0-9]{8}$'),
  mode text NOT NULL,
  host_id bigint NOT NULL REFERENCES songky_users(id) ON DELETE CASCADE,
  guest_id bigint REFERENCES songky_users(id) ON DELETE SET NULL,
  opponent text NOT NULL CHECK (opponent IN ('human', 'cpu')),
  game jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CHECK (host_id IS DISTINCT FROM guest_id),
  CHECK (opponent = 'human' OR guest_id IS NULL)
);

ALTER TABLE songky_rooms DROP CONSTRAINT IF EXISTS songky_rooms_mode_check;
ALTER TABLE songky_rooms ADD CONSTRAINT songky_rooms_mode_check CHECK (mode IN (
  'song', 'sb', 'xq', 'up', 'ch', 'shogi', 'janggi', 'makruk', 'sittuyin', 'go', 'caro',
  'gomoku', 'renju', 'othello', 'hex', 'draughts', 'checkers', 'chinese', 'oaq', 'kalah', 'oware', 'bao'
));

CREATE INDEX IF NOT EXISTS songky_rooms_browse_idx
  ON songky_rooms (mode, updated_at DESC) WHERE closed_at IS NULL;

CREATE TABLE IF NOT EXISTS songky_presence (
  user_id bigint PRIMARY KEY REFERENCES songky_users(id) ON DELETE CASCADE,
  seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS songky_presence_seen_idx ON songky_presence (seen_at DESC);

CREATE TABLE IF NOT EXISTS songky_room_invites (
  room_code text NOT NULL REFERENCES songky_rooms(code) ON DELETE CASCADE,
  recipient_id bigint NOT NULL REFERENCES songky_users(id) ON DELETE CASCADE,
  sender_id bigint NOT NULL REFERENCES songky_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (room_code, recipient_id)
);

CREATE INDEX IF NOT EXISTS songky_room_invites_recipient_idx
  ON songky_room_invites (recipient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS songky_matches (
  id uuid PRIMARY KEY,
  room_code text NOT NULL,
  red_id bigint REFERENCES songky_users(id) ON DELETE SET NULL,
  blue_id bigint REFERENCES songky_users(id) ON DELETE SET NULL,
  started_at timestamptz,
  ended_at timestamptz,
  data jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS songky_matches_red_idx ON songky_matches (red_id, started_at DESC);
CREATE INDEX IF NOT EXISTS songky_matches_blue_idx ON songky_matches (blue_id, started_at DESC);

CREATE TABLE IF NOT EXISTS songky_ratings (
  user_id bigint REFERENCES songky_users(id) ON DELETE CASCADE,
  game_type text NOT NULL,
  variant text NOT NULL,
  rating integer NOT NULL DEFAULT 1200,
  PRIMARY KEY (user_id, game_type, variant)
);

-- A public lobby board can host successive independent room sessions.
ALTER TABLE songky_rooms ADD COLUMN IF NOT EXISTS showcase_code text;
CREATE UNIQUE INDEX IF NOT EXISTS songky_rooms_showcase_open_idx
  ON songky_rooms (showcase_code) WHERE showcase_code IS NOT NULL AND closed_at IS NULL;

ALTER TABLE songky_users
  ADD COLUMN IF NOT EXISTS profile_bio text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS profile_visible boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS avatar_jpeg bytea,
  ADD COLUMN IF NOT EXISTS avatar_version integer NOT NULL DEFAULT 0;
