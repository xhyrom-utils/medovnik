import type { Hono } from "hono";
import { getPlayerByDiscordId, listPlayers } from "../db";
import type { AppDeps } from "../deps";
import { publicConfigFromEnv, readConfig, type Env } from "../env";
import { currentUser } from "../http";
import { fetchServerStatus, OFFLINE_STATUS, type ServerStatus } from "../serverStatus";
import { renderStatusBadge } from "../statusBadge";
import { normalizeMcName } from "../validation";

const MCHEADS_API = "https://mc-heads.net";
const USER_AGENT = "medovnik-www/1.0 (+https://medovnik.xhyrom.dev)";
const STATUS_BADGE_CACHE_SECONDS = 60;
const STATUS_JSON_CACHE_SECONDS = 30;
const AVATAR_CACHE_SECONDS = 86_400;
const AVATAR_MISS_CACHE_SECONDS = 300;
const UNAUTHORIZED_MESSAGE = "Sign in with Discord.";
const FORBIDDEN_MESSAGE = "Only players linked to Medovník can see who is online.";

async function loadPublicStatus(env: Env, fetchImpl: typeof fetch): Promise<ServerStatus> {
  const cfg = publicConfigFromEnv(env);
  if (cfg.serverAddress === null) return OFFLINE_STATUS;
  try {
    return await fetchServerStatus(cfg.serverAddress, cfg.serverPort, fetchImpl);
  } catch {
    return OFFLINE_STATUS;
  }
}

function avatarNotFound(): Response {
  return new Response(null, {
    status: 404,
    headers: { "Cache-Control": `public, max-age=${AVATAR_MISS_CACHE_SECONDS}` },
  });
}

async function proxyMcHeadsImage(path: string, fetchImpl: typeof fetch): Promise<Response> {
  try {
    const upstream = await fetchImpl(`${MCHEADS_API}${path}`, {
      headers: { Accept: "image/png,image/*;q=0.8", "User-Agent": USER_AGENT },
      cf: { cacheEverything: true, cacheTtl: AVATAR_CACHE_SECONDS },
    });
    const contentType = (upstream.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!upstream.ok || !contentType.startsWith("image/")) return avatarNotFound();

    const image = await upstream.arrayBuffer();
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
}

/**
 * Player roster, online state and safe profile details for signed-in players who are linked to
 * a Minecraft username on the list (or admins). No IPs or Discord IDs leave this endpoint.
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
    const status = await loadPublicStatus(c.env, deps.fetch);
    const onlineNames = new Set(status.sampleNames);
    return c.json({
      players: rows.map((row) => ({
        mcName: row.mc_name,
        online: status.online && onlineNames.has(row.mc_name.toLowerCase()),
        discordUsername: row.discord_username,
        discordDisplayName: row.discord_display_name,
        linkedAt: row.created_at,
      })),
      status: {
        online: status.online,
        playersOnline: status.playersOnline,
        playersMax: status.playersMax,
        version: status.version,
      },
    });
  });

  app.get("/api/status", async (c) => {
    const status = await loadPublicStatus(c.env, deps.fetch);
    return new Response(
      JSON.stringify({
        online: status.online,
        playersOnline: status.playersOnline,
        playersMax: status.playersMax,
        version: status.version,
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": `public, max-age=${STATUS_JSON_CACHE_SECONDS}`,
          "X-Content-Type-Options": "nosniff",
          "Access-Control-Allow-Origin": "*",
        },
      },
    );
  });

  app.get("/api/status.svg", async (c) => {
    const status = await loadPublicStatus(c.env, deps.fetch);
    return new Response(renderStatusBadge(status), {
      status: 200,
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": `public, max-age=${STATUS_BADGE_CACHE_SECONDS}`,
        "X-Content-Type-Options": "nosniff",
        "Access-Control-Allow-Origin": "*",
      },
    });
  });

  app.get("/api/avatar/:mcName", async (c) => {
    const mcName = normalizeMcName(c.req.param("mcName"));
    if (mcName === null) return avatarNotFound();
    return await proxyMcHeadsImage(`/avatar/${encodeURIComponent(mcName)}/64`, deps.fetch);
  });

  app.get("/api/player-render/:mcName", async (c) => {
    const mcName = normalizeMcName(c.req.param("mcName"));
    if (mcName === null) return avatarNotFound();
    return await proxyMcHeadsImage(`/body/${encodeURIComponent(mcName)}/right`, deps.fetch);
  });
}
