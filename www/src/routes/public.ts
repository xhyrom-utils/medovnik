import type { Hono } from "hono";
import { getPlayerByDiscordId, listPlayers } from "../db";
import type { AppDeps } from "../deps";
import { readConfig, type Env } from "../env";
import { currentUser } from "../http";
import { normalizeMcName } from "../validation";

const MCSTATUS_API = "https://api.mcstatus.io/v2/status/java/";
const MOJANG_PROFILE_API = "https://api.mojang.com/users/profiles/minecraft/";
const CRAFATAR_AVATAR_API = "https://crafatar.com/avatars/";
const USER_AGENT = "medovnik-www/1.0 (+https://medovnik.xhyrom.dev)";
const UUID_RE = /^[0-9a-f]{32}$/i;
const AVATAR_CACHE_SECONDS = 86_400;
const AVATAR_MISS_CACHE_SECONDS = 300;
const STATUS_CACHE_SECONDS = 60;
const UNAUTHORIZED_MESSAGE = "Sign in with Discord.";
const FORBIDDEN_MESSAGE = "Only players linked to Medovník can see who is online.";

interface ServerStatus {
  online: boolean;
  playersOnline: number;
  playersMax: number;
  version: string | null;
  sampleNames: string[];
}

const OFFLINE_STATUS: ServerStatus = {
  online: false,
  playersOnline: 0,
  playersMax: 0,
  version: null,
  sampleNames: [],
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

function cleanMinecraftText(value: string): string {
  return value.replace(/§./g, "").trim();
}

function parseServerStatus(payload: unknown): ServerStatus {
  const root = asRecord(payload);
  if (root === null || root.online !== true) return OFFLINE_STATUS;

  const players = asRecord(root.players);
  const version = asRecord(root.version);
  const sample = new Set<string>();

  if (players !== null && Array.isArray(players.list)) {
    for (const entry of players.list) {
      const record = asRecord(entry);
      const rawName = record !== null && typeof record.name_clean === "string" ? record.name_clean : null;
      if (rawName === null) continue;
      const name = normalizeMcName(cleanMinecraftText(rawName));
      if (name !== null) sample.add(name.toLowerCase());
    }
  }

  const versionName =
    version !== null && typeof version.name_clean === "string"
      ? cleanMinecraftText(version.name_clean)
      : "";

  return {
    online: true,
    playersOnline: toCount(players?.online),
    playersMax: toCount(players?.max),
    version: versionName === "" ? null : versionName,
    sampleNames: [...sample],
  };
}

async function fetchServerStatus(
  host: string,
  port: number | null,
  fetchImpl: typeof fetch,
): Promise<ServerStatus> {
  const target = new URL(`${MCSTATUS_API}${encodeURIComponent(host)}`);
  if (port !== null) target.searchParams.set("port", String(port));

  const res = await fetchImpl(target.toString(), {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    cf: { cacheEverything: true, cacheTtl: STATUS_CACHE_SECONDS },
  });
  if (!res.ok) return OFFLINE_STATUS;
  return parseServerStatus(await res.json());
}

function avatarNotFound(): Response {
  return new Response(null, {
    status: 404,
    headers: { "Cache-Control": `public, max-age=${AVATAR_MISS_CACHE_SECONDS}` },
  });
}

/**
 * Player roster and online state, limited to signed-in players who are linked to a Minecraft
 * username on the list (or admins). No IPs, Discord IDs, or timestamps leave this endpoint.
 */
export function registerPublicRoutes(app: Hono<{ Bindings: Env }>, deps: AppDeps): void {
  app.get("/api/players", async (c) => {
    const cfg = readConfig(c.env);
    const session = await currentUser(c, cfg, deps.now());
    if (session === null) {
      return c.json({ error: "unauthorized", message: UNAUTHORIZED_MESSAGE }, 401);
    }

    const linked = await getPlayerByDiscordId(c.env.DB, session.uid);
    if (linked === null && !cfg.adminIds.includes(session.uid)) {
      return c.json({ error: "forbidden", message: FORBIDDEN_MESSAGE }, 403);
    }

    const rows = await listPlayers(c.env.DB);

    let status = OFFLINE_STATUS;
    if (cfg.mcServerAddress !== null) {
      try {
        status = await fetchServerStatus(cfg.mcServerAddress, cfg.mcServerPort, deps.fetch);
      } catch {
        status = OFFLINE_STATUS;
      }
    }

    const onlineNames = new Set(status.sampleNames);
    return c.json({
      players: rows.map((row) => ({
        mcName: row.mc_name,
        online: status.online && onlineNames.has(row.mc_name.toLowerCase()),
      })),
      status: {
        online: status.online,
        playersOnline: status.playersOnline,
        playersMax: status.playersMax,
        version: status.version,
      },
    });
  });

  app.get("/api/avatar/:mcName", async (c) => {
    const mcName = normalizeMcName(c.req.param("mcName"));
    if (mcName === null) return avatarNotFound();

    try {
      const profileRes = await deps.fetch(`${MOJANG_PROFILE_API}${encodeURIComponent(mcName)}`, {
        headers: { Accept: "application/json", "User-Agent": USER_AGENT },
        cf: { cacheEverything: true, cacheTtl: AVATAR_CACHE_SECONDS },
      });
      if (!profileRes.ok) return avatarNotFound();

      const profile: unknown = await profileRes.json();
      const record = asRecord(profile);
      const uuid = record !== null && typeof record.id === "string" ? record.id : "";
      if (!UUID_RE.test(uuid)) return avatarNotFound();

      const avatarRes = await deps.fetch(`${CRAFATAR_AVATAR_API}${uuid.toLowerCase()}?size=64&overlay`, {
        headers: { Accept: "image/png", "User-Agent": USER_AGENT },
        cf: { cacheEverything: true, cacheTtl: AVATAR_CACHE_SECONDS },
      });
      const contentType = (avatarRes.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      if (!avatarRes.ok || !contentType.startsWith("image/")) return avatarNotFound();

      const image = await avatarRes.arrayBuffer();
      if (image.byteLength === 0) return avatarNotFound();

      return new Response(image, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": `public, max-age=${AVATAR_CACHE_SECONDS}, immutable`,
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch {
      return avatarNotFound();
    }
  });
}
