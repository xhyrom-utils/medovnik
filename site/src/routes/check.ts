import type { Hono } from "hono";
import { getPlayerByMcName } from "../db";
import { readConfig, type Env } from "../env";
import { readJsonObject } from "../http";
import { ipMatches, normalizeIp } from "../ip";
import { constantTimeEqual } from "../session";
import { normalizeMcName } from "../validation";

const INVALID_REQUEST_MESSAGE = "Požiadavka nemá správny tvar.";
const UNAUTHORIZED_MESSAGE = "Prihlás sa Discordom.";

function bearerToken(header: string | undefined): string | null {
  if (header === undefined || !header.startsWith("Bearer ")) return null;
  return header.slice("Bearer ".length);
}

export function registerCheckRoutes(app: Hono<{ Bindings: Env }>): void {
  app.post("/api/check", async (c) => {
    const cfg = readConfig(c.env);
    const token = bearerToken(c.req.header("authorization"));
    if (token === null || !(await constantTimeEqual(token, cfg.pluginApiKey))) {
      return c.json({ error: "unauthorized", message: UNAUTHORIZED_MESSAGE }, 401);
    }

    const body = await readJsonObject(c);
    if (body === null) {
      return c.json({ error: "invalid_request", message: INVALID_REQUEST_MESSAGE }, 400);
    }

    const mcName = normalizeMcName(body.mcName);
    const ip = normalizeIp(body.ip);
    if (mcName === null || ip === null) {
      return c.json({ error: "invalid_request", message: INVALID_REQUEST_MESSAGE }, 400);
    }

    const row = await getPlayerByMcName(c.env.DB, mcName);
    if (row === null) {
      return c.json({ allow: false, reason: "not_linked" });
    }
    if (!row.ipv4 && !row.ipv6) {
      return c.json({ allow: false, reason: "no_ip", mcName: row.mc_name });
    }
    if (ipMatches(row, ip.value)) {
      return c.json({ allow: true, mcName: row.mc_name });
    }
    return c.json({ allow: false, reason: "ip_mismatch", mcName: row.mc_name });
  });
}
