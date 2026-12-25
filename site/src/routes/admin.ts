import type { Context, Hono } from "hono";
import {
  createPlayer,
  deletePlayer,
  getPlayerByDiscordId,
  getPlayerByMcName,
  listPlayers,
  setPlayerIpv4,
  toPlayerDto,
} from "../db";
import type { AppDeps } from "../deps";
import { readConfig, type AppConfig, type Env } from "../env";
import { currentUser, readJsonObject, requireJsonMutation } from "../http";
import { normalizeIpv4 } from "../ip";
import type { SessionUser } from "../session";
import { normalizeDiscordId, normalizeMcName } from "../validation";

const INVALID_MC_NAME_MESSAGE =
  "Minecraft username must be 3–16 characters (letters, numbers, underscore).";
const INVALID_DISCORD_ID_MESSAGE =
  "Discord ID is the numeric account ID (17–20 digits), not a name with @.";
const INVALID_IP_MESSAGE = "That doesn't look like a valid IP address. Example: 85.248.12.34.";
const INVALID_REQUEST_MESSAGE = "The request is malformed.";
const NICK_TAKEN_MESSAGE = "This Minecraft username is already linked to another account.";
const NOT_FOUND_MESSAGE = "That player is no longer on the list.";
const UNAUTHORIZED_MESSAGE = "Sign in with Discord.";
const FORBIDDEN_MESSAGE = "This page is for the admin only.";

function discordTakenMessage(mcName: string): string {
  return `This Discord account is already linked to the nick ${mcName}.`;
}

async function requireAdmin(
  c: Context<{ Bindings: Env }>,
  cfg: AppConfig,
  nowMs: number,
): Promise<{ user: SessionUser } | Response> {
  const user = await currentUser(c, cfg, nowMs);
  if (user === null) {
    return c.json({ error: "unauthorized", message: UNAUTHORIZED_MESSAGE }, 401);
  }
  if (!cfg.adminIds.includes(user.uid)) {
    return c.json({ error: "forbidden", message: FORBIDDEN_MESSAGE }, 403);
  }
  return { user };
}

export function registerAdminRoutes(app: Hono<{ Bindings: Env }>, deps: AppDeps): void {
  app.get("/api/admin/players", async (c) => {
    const cfg = readConfig(c.env);
    const auth = await requireAdmin(c, cfg, deps.now());
    if (auth instanceof Response) return auth;

    const rows = await listPlayers(c.env.DB);
    return c.json({ players: rows.map(toPlayerDto) });
  });

  app.post("/api/admin/players", async (c) => {
    const rejected = requireJsonMutation(c);
    if (rejected !== null) return rejected;

    const cfg = readConfig(c.env);
    const auth = await requireAdmin(c, cfg, deps.now());
    if (auth instanceof Response) return auth;

    const body = await readJsonObject(c);
    if (body === null) {
      return c.json({ error: "invalid_request", message: INVALID_REQUEST_MESSAGE }, 400);
    }

    const mcName = normalizeMcName(body.mcName);
    if (mcName === null) {
      return c.json({ error: "invalid_mc_name", message: INVALID_MC_NAME_MESSAGE }, 400);
    }
    const discordId = normalizeDiscordId(body.discordId);
    if (discordId === null) {
      return c.json({ error: "invalid_discord_id", message: INVALID_DISCORD_ID_MESSAGE }, 400);
    }

    let ipv4: string | null = null;
    const rawIpv4 = body.ipv4;
    if (rawIpv4 !== undefined && rawIpv4 !== null && rawIpv4 !== "") {
      ipv4 = normalizeIpv4(rawIpv4);
      if (ipv4 === null) {
        return c.json({ error: "invalid_ip", message: INVALID_IP_MESSAGE }, 400);
      }
    }

    const existingByNick = await getPlayerByMcName(c.env.DB, mcName);
    if (existingByNick !== null) {
      return c.json({ error: "nick_taken", message: NICK_TAKEN_MESSAGE }, 409);
    }
    const existingByDiscord = await getPlayerByDiscordId(c.env.DB, discordId);
    if (existingByDiscord !== null) {
      return c.json(
        { error: "discord_taken", message: discordTakenMessage(existingByDiscord.mc_name) },
        409,
      );
    }

    try {
      const row = await createPlayer(c.env.DB, {
        mcName,
        discordId,
        ipv4,
        now: new Date(deps.now()).toISOString(),
      });
      return c.json({ player: toPlayerDto(row) }, 201);
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (!/unique constraint/i.test(message) && !/sqlite_constraint_unique/i.test(message)) {
        throw err;
      }
      if (message.includes("mc_name")) {
        return c.json({ error: "nick_taken", message: NICK_TAKEN_MESSAGE }, 409);
      }
      const conflict = await getPlayerByDiscordId(c.env.DB, discordId);
      return c.json(
        { error: "discord_taken", message: discordTakenMessage(conflict?.mc_name ?? mcName) },
        409,
      );
    }
  });

  app.patch("/api/admin/players/:mcName", async (c) => {
    const rejected = requireJsonMutation(c);
    if (rejected !== null) return rejected;

    const cfg = readConfig(c.env);
    const auth = await requireAdmin(c, cfg, deps.now());
    if (auth instanceof Response) return auth;

    const mcName = normalizeMcName(c.req.param("mcName"));
    if (mcName === null) {
      return c.json({ error: "not_found", message: NOT_FOUND_MESSAGE }, 404);
    }

    const body = await readJsonObject(c);
    if (body === null) {
      return c.json({ error: "invalid_request", message: INVALID_REQUEST_MESSAGE }, 400);
    }
    if (!("ipv4" in body)) {
      return c.json({ error: "invalid_request", message: INVALID_REQUEST_MESSAGE }, 400);
    }

    let ipv4: string | null = null;
    const rawIpv4 = body.ipv4;
    if (rawIpv4 !== null && rawIpv4 !== "") {
      ipv4 = normalizeIpv4(rawIpv4);
      if (ipv4 === null) {
        return c.json({ error: "invalid_ip", message: INVALID_IP_MESSAGE }, 400);
      }
    }

    const row = await setPlayerIpv4(
      c.env.DB,
      mcName,
      ipv4,
      new Date(deps.now()).toISOString(),
    );
    if (row === null) {
      return c.json({ error: "not_found", message: NOT_FOUND_MESSAGE }, 404);
    }
    return c.json({ player: toPlayerDto(row) });
  });

  app.delete("/api/admin/players/:mcName", async (c) => {
    const rejected = requireJsonMutation(c);
    if (rejected !== null) return rejected;

    const cfg = readConfig(c.env);
    const auth = await requireAdmin(c, cfg, deps.now());
    if (auth instanceof Response) return auth;

    const mcName = normalizeMcName(c.req.param("mcName"));
    if (mcName === null) {
      return c.json({ error: "not_found", message: NOT_FOUND_MESSAGE }, 404);
    }
    const deleted = await deletePlayer(c.env.DB, mcName);
    if (!deleted) {
      return c.json({ error: "not_found", message: NOT_FOUND_MESSAGE }, 404);
    }
    return c.json({ ok: true });
  });
}
