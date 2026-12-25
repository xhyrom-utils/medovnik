import type { Hono } from "hono";
import { getPlayerByDiscordId, updatePlayerIpState } from "../db";
import type { AppDeps } from "../deps";
import { publicConfig, readConfig, type Env } from "../env";
import { currentUser, readJsonObject, requireJsonMutation } from "../http";
import { normalizeIp, normalizeIpv4 } from "../ip";

const INVALID_IP_MESSAGE = "That doesn't look like a valid IP address. Example: 85.248.12.34.";
const INVALID_REQUEST_MESSAGE = "The request is malformed.";
const UNAUTHORIZED_MESSAGE = "Sign in with Discord.";
const NOT_LINKED_MESSAGE = "This Discord account isn't linked to a Minecraft username yet.";

export function registerAccountRoutes(app: Hono<{ Bindings: Env }>, deps: AppDeps): void {
  app.get("/api/me", async (c) => {
    const cfg = readConfig(c.env);
    const session = await currentUser(c, cfg, deps.now());
    const config = publicConfig(cfg);

    if (session === null) {
      return c.json({ authenticated: false, isAdmin: false, linked: null, config });
    }

    const row = await getPlayerByDiscordId(c.env.DB, session.uid);
    const linked =
      row === null
        ? null
        : {
            mcName: row.mc_name,
            ipv4: row.ipv4,
            ipv6: row.ipv6,
            ipUpdatedAt: row.ip_updated_at,
            linkedAt: row.created_at,
          };

    return c.json({
      authenticated: true,
      user: {
        id: session.uid,
        username: session.uname,
        displayName: session.name,
        avatarUrl: session.avatar,
      },
      isAdmin: cfg.adminIds.includes(session.uid),
      linked,
      config,
    });
  });

  app.post("/api/ip", async (c) => {
    const rejected = requireJsonMutation(c);
    if (rejected !== null) return rejected;

    const cfg = readConfig(c.env);
    const nowMs = deps.now();
    const session = await currentUser(c, cfg, nowMs);
    if (session === null) {
      return c.json({ error: "unauthorized", message: UNAUTHORIZED_MESSAGE }, 401);
    }

    const body = await readJsonObject(c);
    if (body === null) {
      return c.json({ error: "invalid_request", message: INVALID_REQUEST_MESSAGE }, 400);
    }

    let claimed: string | null = null;
    const rawIpv4 = body.ipv4;
    if (rawIpv4 !== undefined && rawIpv4 !== null && rawIpv4 !== "") {
      claimed = normalizeIpv4(rawIpv4);
      if (claimed === null) {
        return c.json({ error: "invalid_ip", message: INVALID_IP_MESSAGE }, 400);
      }
    }

    const row = await getPlayerByDiscordId(c.env.DB, session.uid);
    if (row === null) {
      return c.json({ error: "not_linked", message: NOT_LINKED_MESSAGE }, 403);
    }

    const observed = normalizeIp(c.req.header("cf-connecting-ip"));
    const newV4 = observed?.kind === "ipv4" ? observed.value : claimed;
    const newV6 = observed?.kind === "ipv6" ? observed.value : null;
    const nextV4 = newV4 ?? row.ipv4;
    const nextV6 = newV6 ?? row.ipv6;
    const changed = newV4 !== null || newV6 !== null;
    const isoNow = new Date(nowMs).toISOString();
    const updatedAt = changed ? isoNow : row.ip_updated_at;

    if (changed) {
      await updatePlayerIpState(
        c.env.DB,
        row.mc_name,
        { ipv4: nextV4, ipv6: nextV6, ipUpdatedAt: updatedAt },
        isoNow,
      );
    }

    return c.json({
      ipv4: nextV4,
      ipv6: nextV6,
      ipUpdatedAt: updatedAt,
      ...(newV4 !== null ? {} : { warning: "ipv4_unknown" }),
    });
  });
}
