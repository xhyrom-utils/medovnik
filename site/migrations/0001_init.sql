CREATE TABLE players (
  mc_name              TEXT PRIMARY KEY COLLATE NOCASE,
  discord_id           TEXT NOT NULL UNIQUE,
  discord_username     TEXT,
  discord_display_name TEXT,
  discord_avatar       TEXT,
  ipv4                 TEXT,
  ipv6                 TEXT,
  ip_updated_at        TEXT,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  last_login_at        TEXT
);
CREATE INDEX idx_players_discord_id ON players(discord_id);
