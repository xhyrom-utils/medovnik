import type { DiscordUser } from "./auth";

export interface PlayerRow {
  mc_name: string;
  discord_id: string;
  discord_username: string | null;
  discord_display_name: string | null;
  discord_avatar: string | null;
  ipv4: string | null;
  ipv6: string | null;
  ip_updated_at: string | null;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export interface PlayerDto {
  mcName: string;
  discordId: string;
  discordUsername: string | null;
  discordDisplayName: string | null;
  discordAvatarUrl: string | null;
  ipv4: string | null;
  ipv6: string | null;
  ipUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export function toPlayerDto(row: PlayerRow): PlayerDto {
  return {
    mcName: row.mc_name,
    discordId: row.discord_id,
    discordUsername: row.discord_username,
    discordDisplayName: row.discord_display_name,
    discordAvatarUrl: row.discord_avatar
      ? `https://cdn.discordapp.com/avatars/${row.discord_id}/${row.discord_avatar}.png?size=128`
      : null,
    ipv4: row.ipv4,
    ipv6: row.ipv6,
    ipUpdatedAt: row.ip_updated_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at,
  };
}

export async function getPlayerByDiscordId(
  db: D1Database,
  discordId: string,
): Promise<PlayerRow | null> {
  return await db
    .prepare("SELECT * FROM players WHERE discord_id = ?")
    .bind(discordId)
    .first<PlayerRow>();
}

export async function getPlayerByMcName(
  db: D1Database,
  mcName: string,
): Promise<PlayerRow | null> {
  return await db
    .prepare("SELECT * FROM players WHERE mc_name = ?")
    .bind(mcName)
    .first<PlayerRow>();
}

export async function listPlayers(db: D1Database): Promise<PlayerRow[]> {
  const result = await db
    .prepare("SELECT * FROM players ORDER BY mc_name COLLATE NOCASE ASC")
    .all<PlayerRow>();
  return result.results;
}

export async function createPlayer(
  db: D1Database,
  input: { mcName: string; discordId: string; ipv4: string | null; now: string },
): Promise<PlayerRow> {
  await db
    .prepare(
      "INSERT INTO players (mc_name, discord_id, ipv4, ip_updated_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(
      input.mcName,
      input.discordId,
      input.ipv4,
      input.ipv4 ? input.now : null,
      input.now,
      input.now,
    )
    .run();
  const row = await getPlayerByMcName(db, input.mcName);
  if (row === null) throw new Error("Player insert did not persist.");
  return row;
}

export async function updatePlayerIpState(
  db: D1Database,
  mcName: string,
  state: { ipv4: string | null; ipv6: string | null; ipUpdatedAt: string | null },
  now: string,
): Promise<PlayerRow | null> {
  await db
    .prepare(
      "UPDATE players SET ipv4 = ?, ipv6 = ?, ip_updated_at = ?, updated_at = ? WHERE mc_name = ?",
    )
    .bind(state.ipv4, state.ipv6, state.ipUpdatedAt, now, mcName)
    .run();
  return await getPlayerByMcName(db, mcName);
}

export async function setPlayerIpv4(
  db: D1Database,
  mcName: string,
  ipv4: string | null,
  now: string,
): Promise<PlayerRow | null> {
  const row = await getPlayerByMcName(db, mcName);
  if (row === null) return null;
  const ipUpdatedAt = ipv4 ? now : row.ipv6 ? row.ip_updated_at : null;
  await db
    .prepare("UPDATE players SET ipv4 = ?, ip_updated_at = ?, updated_at = ? WHERE mc_name = ?")
    .bind(ipv4, ipUpdatedAt, now, row.mc_name)
    .run();
  return await getPlayerByMcName(db, row.mc_name);
}

export async function deletePlayer(db: D1Database, mcName: string): Promise<boolean> {
  const result = await db.prepare("DELETE FROM players WHERE mc_name = ?").bind(mcName).run();
  return result.meta.changes > 0;
}

function avatarHashFromUrl(avatarUrl: string | null): string | null {
  if (avatarUrl === null || avatarUrl === "") return null;
  const match = /\/avatars\/\d+\/([^/?#]+)\.(?:png|gif|webp)(?:[?#].*)?$/i.exec(avatarUrl);
  if (match !== null) return match[1];
  return avatarUrl.includes("/") ? null : avatarUrl;
}

export async function touchLogin(
  db: D1Database,
  discordId: string,
  user: DiscordUser,
  now: string,
): Promise<void> {
  await db
    .prepare(
      "UPDATE players SET discord_username = ?, discord_display_name = ?, discord_avatar = ?, last_login_at = ? WHERE discord_id = ?",
    )
    .bind(
      user.username,
      user.displayName,
      avatarHashFromUrl(user.avatarUrl),
      now,
      discordId,
    )
    .run();
}
