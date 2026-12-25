import type { AppConfig } from "./env";
import { normalizeDiscordId } from "./validation";

export interface DiscordUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export type NextPath = "/app" | "/admin";

export const OAUTH_STATE_COOKIE = "medovnik_oauth_state";

const DISCORD_AUTHORIZE_URL = "https://discord.com/oauth2/authorize";
const DISCORD_TOKEN_URL = "https://discord.com/api/oauth2/token";
const DISCORD_USER_URL = "https://discord.com/api/v10/users/@me";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function toBase64Url(text: string): string {
  const bytes = encoder.encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string): string | null {
  if (value === "" || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const padded =
    value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return decoder.decode(bytes);
  } catch {
    return null;
  }
}

export function safeNext(input: unknown): NextPath {
  return input === "/admin" ? "/admin" : "/app";
}

export function encodeOAuthState(state: string, next: NextPath): string {
  return toBase64Url(JSON.stringify({ state, next }));
}

export function decodeOAuthState(
  value: string | undefined,
): { state: string; next: NextPath } | null {
  if (typeof value !== "string" || value === "") return null;
  const json = fromBase64Url(value);
  if (json === null) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    const { state, next } = record;
    if (typeof state !== "string" || state === "") return null;
    if (next !== "/app" && next !== "/admin") return null;
    return { state, next };
  } catch {
    return null;
  }
}

export function buildAuthorizeUrl(cfg: AppConfig, state: string): string {
  const url = new URL(DISCORD_AUTHORIZE_URL);
  url.searchParams.set("client_id", cfg.discordClientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", `${cfg.publicUrl}/auth/callback`);
  url.searchParams.set("scope", "identify");
  url.searchParams.set("state", state);
  return url.toString();
}

async function readJson(response: Response, context: string): Promise<Record<string, unknown>> {
  if (!response.ok) throw new Error(`${context} failed.`);
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new Error(`${context} returned an invalid payload.`);
  }
  return body as Record<string, unknown>;
}

export async function exchangeCodeAndFetchUser(
  cfg: AppConfig,
  code: string,
  fetchImpl: typeof fetch,
): Promise<DiscordUser> {
  const body = new URLSearchParams({
    client_id: cfg.discordClientId,
    client_secret: cfg.discordClientSecret,
    grant_type: "authorization_code",
    code,
    redirect_uri: `${cfg.publicUrl}/auth/callback`,
  });

  const tokenResponse = await fetchImpl(DISCORD_TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: body.toString(),
  });
  const tokenPayload = await readJson(tokenResponse, "Discord token exchange");
  const accessToken = tokenPayload.access_token;
  if (typeof accessToken !== "string" || accessToken === "") {
    throw new Error("Discord token exchange returned no access token.");
  }

  const userResponse = await fetchImpl(DISCORD_USER_URL, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });
  const userPayload = await readJson(userResponse, "Discord user lookup");

  const id = normalizeDiscordId(userPayload.id);
  if (id === null) throw new Error("Discord user lookup returned an invalid id.");
  const username = userPayload.username;
  if (typeof username !== "string" || username === "") {
    throw new Error("Discord user lookup returned an invalid username.");
  }

  const globalName = userPayload.global_name;
  const displayName =
    typeof globalName === "string" && globalName !== "" ? globalName : username;
  const avatar = userPayload.avatar;
  const avatarUrl =
    typeof avatar === "string" && avatar !== ""
      ? `https://cdn.discordapp.com/avatars/${id}/${avatar}.png?size=128`
      : null;

  return { id, username, displayName, avatarUrl };
}
