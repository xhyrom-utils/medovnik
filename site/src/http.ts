import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import type { AppConfig, Env } from "./env";
import { SESSION_COOKIE, verifySession, type SessionUser } from "./session";

export function requireJsonMutation(c: Context<{ Bindings: Env }>): Response | null {
  const contentType = (c.req.header("content-type") ?? "").trim().toLowerCase();
  if (!contentType.startsWith("application/json")) {
    return c.json(
      { error: "unsupported_media_type", message: "Neplatný formát požiadavky." },
      415,
    );
  }

  const origin = c.req.header("origin");
  if (origin !== undefined && origin !== new URL(c.req.url).origin) {
    return c.json({ error: "forbidden", message: "Požiadavka bola zamietnutá." }, 403);
  }

  return null;
}

export async function readJsonObject(
  c: Context<{ Bindings: Env }>,
): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await c.req.json();
    if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function currentUser(
  c: Context<{ Bindings: Env }>,
  cfg: AppConfig,
  nowMs: number = Date.now(),
): Promise<SessionUser | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (token === undefined) return null;
  return await verifySession(token, cfg.sessionSecret, Math.floor(nowMs / 1000));
}
