const MC_NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const DISCORD_ID_RE = /^\d{17,20}$/;

export function normalizeMcName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim();
  return MC_NAME_RE.test(value) ? value : null;
}

export function normalizeDiscordId(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim();
  return DISCORD_ID_RE.test(value) ? value : null;
}
