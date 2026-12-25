import { vi } from "vitest";
import { createApp } from "../src/app";
import type { DiscordUser } from "../src/auth";
import type { AppDeps } from "../src/deps";
import type { Env } from "../src/env";
import { SESSION_COOKIE, signSession } from "../src/session";

export const BASE = "http://localhost:8787";
export const ADMIN_ID = "100000000000000001";
export const FRIEND_ID = "200000000000000002";
export const OTHER_ID = "300000000000000003";

export function makeApp(deps?: Partial<AppDeps>) {
  return createApp(deps);
}

export interface CookieOverrides {
  uname?: string;
  name?: string;
  avatar?: string | null;
  nowSeconds?: number;
  ttlSeconds?: number;
}

export async function cookieFor(
  env: Pick<Env, "SESSION_SECRET">,
  userId: string,
  overrides: CookieOverrides = {},
): Promise<string> {
  const nowSeconds = overrides.nowSeconds ?? Math.floor(Date.now() / 1000);
  const token = await signSession(
    {
      uid: userId,
      uname: overrides.uname ?? "tester",
      name: overrides.name ?? "Tester",
      avatar: overrides.avatar ?? null,
    },
    env.SESSION_SECRET,
    nowSeconds,
    overrides.ttlSeconds,
  );
  return `${SESSION_COOKIE}=${token}`;
}

export function allSetCookies(res: Response): string[] {
  const headers = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === "function") {
    const values = headers.getSetCookie();
    if (values.length > 0) return values;
  }
  const combined = res.headers.get("set-cookie");
  if (!combined) return [];
  return combined.split(/,\s*(?=medovnik_)/);
}

export function cookieValue(res: Response, name: string): string | undefined {
  const prefix = `${name}=`;
  const header = allSetCookies(res).find((cookie) => cookie.startsWith(prefix));
  if (header === undefined) return undefined;
  const rest = header.slice(prefix.length);
  const semicolon = rest.indexOf(";");
  return semicolon === -1 ? rest : rest.slice(0, semicolon);
}

function avatarHashFromUrl(url: string | null): string | null {
  if (url === null) return null;
  const match = /\/avatars\/\d+\/([^/?#]+)\.(?:png|gif|webp)(?:[?#].*)?$/i.exec(url);
  return match ? match[1] : null;
}

export function mockDiscordFetch(user: DiscordUser) {
  return vi.fn<typeof fetch>(async (input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes("/oauth2/token")) {
      return new Response(
        JSON.stringify({
          access_token: "test-access-token",
          token_type: "Bearer",
          expires_in: 3600,
          scope: "identify",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.includes("/users/@me")) {
      return new Response(
        JSON.stringify({
          id: user.id,
          username: user.username,
          global_name: user.displayName === "" ? null : user.displayName,
          avatar: avatarHashFromUrl(user.avatarUrl),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response("not found", { status: 404 });
  });
}

export async function resetPlayers(db: D1Database): Promise<void> {
  await db.prepare("DELETE FROM players").run();
}
