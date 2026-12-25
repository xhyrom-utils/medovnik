import type { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import {
  OAUTH_STATE_COOKIE,
  buildAuthorizeUrl,
  decodeOAuthState,
  encodeOAuthState,
  exchangeCodeAndFetchUser,
  safeNext,
  type DiscordUser,
} from "../auth";
import { touchLogin } from "../db";
import type { AppDeps } from "../deps";
import { readConfig, type Env } from "../env";
import { requireJsonMutation } from "../http";
import {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  constantTimeEqual,
  signSession,
} from "../session";

const STATE_COOKIE_MAX_AGE = 600;

function generateState(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function isSecure(publicUrl: string): boolean {
  return publicUrl.startsWith("https://");
}

export function registerAuthRoutes(app: Hono<{ Bindings: Env }>, deps: AppDeps): void {
  app.get("/auth/login", (c) => {
    c.header("Cache-Control", "no-store");
    const cfg = readConfig(c.env);
    const next = safeNext(c.req.query("next"));
    const state = generateState();
    setCookie(c, OAUTH_STATE_COOKIE, encodeOAuthState(state, next), {
      httpOnly: true,
      sameSite: "Lax",
      path: "/auth",
      maxAge: STATE_COOKIE_MAX_AGE,
      secure: isSecure(cfg.publicUrl),
    });
    return c.redirect(buildAuthorizeUrl(cfg, state), 302);
  });

  app.get("/auth/callback", async (c) => {
    c.header("Cache-Control", "no-store");
    const cfg = readConfig(c.env);
    const fail = () => {
      deleteCookie(c, OAUTH_STATE_COOKIE, { path: "/auth" });
      return c.redirect("/app?auth_error=1", 302);
    };

    if (c.req.query("error") !== undefined) return fail();
    const code = c.req.query("code");
    const state = c.req.query("state");
    if (!code || !state) return fail();

    const decoded = decodeOAuthState(getCookie(c, OAUTH_STATE_COOKIE));
    if (decoded === null) return fail();
    if (!(await constantTimeEqual(decoded.state, state))) return fail();

    let user: DiscordUser;
    try {
      user = await exchangeCodeAndFetchUser(cfg, code, deps.fetch);
    } catch {
      return fail();
    }

    const nowMs = deps.now();
    const isoNow = new Date(nowMs).toISOString();
    await touchLogin(c.env.DB, user.id, user, isoNow);

    const token = await signSession(
      {
        uid: user.id,
        uname: user.username,
        name: user.displayName,
        avatar: user.avatarUrl,
      },
      cfg.sessionSecret,
      Math.floor(nowMs / 1000),
    );
    setCookie(c, SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "Lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
      secure: isSecure(cfg.publicUrl),
    });
    deleteCookie(c, OAUTH_STATE_COOKIE, { path: "/auth" });
    return c.redirect(decoded.next, 302);
  });

  app.post("/auth/logout", (c) => {
    c.header("Cache-Control", "no-store");
    const rejected = requireJsonMutation(c);
    if (rejected !== null) return rejected;
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.json({ ok: true });
  });
}
