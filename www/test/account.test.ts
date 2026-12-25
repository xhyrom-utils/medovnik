import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createPlayer,
  getPlayerByDiscordId,
  getPlayerByMcName,
  updatePlayerIpState,
} from "../src/db";
import {
  ADMIN_ID,
  BASE,
  FRIEND_ID,
  allSetCookies,
  cookieFor,
  makeApp,
  resetPlayers,
} from "./helpers";

const FIXED_NOW = Date.parse("2026-12-25T10:00:00.000Z");
const FIXED_NOW_SECONDS = Math.floor(FIXED_NOW / 1000);
const ISO_NOW = new Date(FIXED_NOW).toISOString();
const PUBLIC_CONFIG = {
  serverAddress: "mc.example.test",
  serverPort: null,
  ipv4LookupUrl: "https://api4.ipify.org?format=json",
};
const SESSION_COOKIE_NAME = "medovnik_session";
const SEED_NOW = "2026-01-01T00:00:00.000Z";

interface MeBody {
  authenticated: boolean;
  user?: { id: string; username: string; displayName: string; avatarUrl: string | null };
  isAdmin: boolean;
  linked: Record<string, unknown> | null;
  config: Record<string, unknown>;
}

interface IpBody {
  ipv4: string | null;
  ipv6: string | null;
  ipUpdatedAt: string | null;
  warning?: string;
}

interface ErrorBody {
  error: string;
  message: string;
}

function makeTestApp() {
  return makeApp({ now: () => FIXED_NOW });
}

async function authCookie(userId: string): Promise<string> {
  return cookieFor(env, userId, { nowSeconds: FIXED_NOW_SECONDS });
}

async function seedFriend(ipv4: string | null = null) {
  return createPlayer(env.DB, {
    mcName: "Samo_Nozky",
    discordId: FRIEND_ID,
    ipv4,
    now: SEED_NOW,
  });
}

function postIp(
  app: ReturnType<typeof makeTestApp>,
  cookie: string | null,
  body: unknown,
  headers: Record<string, string> = {},
) {
  const requestHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    ...headers,
  };
  if (cookie !== null) requestHeaders.Cookie = cookie;
  return app.request(
    `${BASE}/api/ip`,
    {
      method: "POST",
      headers: requestHeaders,
      body: typeof body === "string" ? body : JSON.stringify(body),
    },
    env,
  );
}

beforeEach(async () => {
  await resetPlayers(env.DB);
});

describe("GET /api/me", () => {
  it("returns the unauthenticated shape without a cookie", async () => {
    const app = makeTestApp();
    const res = await app.request(`${BASE}/api/me`, {}, env);

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({
      authenticated: false,
      isAdmin: false,
      linked: null,
      config: PUBLIC_CONFIG,
    });
  });

  it("returns the user and a null link for an unlinked Discord account", async () => {
    const app = makeTestApp();
    const res = await app.request(
      `${BASE}/api/me`,
      { headers: { Cookie: await authCookie(FRIEND_ID) } },
      env,
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      authenticated: true,
      user: {
        id: FRIEND_ID,
        username: "tester",
        displayName: "Tester",
        avatarUrl: null,
      },
      isAdmin: false,
      linked: null,
      config: PUBLIC_CONFIG,
    });
  });

  it("marks configured admin ids as admin", async () => {
    const app = makeTestApp();
    const res = await app.request(
      `${BASE}/api/me`,
      { headers: { Cookie: await authCookie(ADMIN_ID) } },
      env,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as MeBody;
    expect(body.authenticated).toBe(true);
    expect(body.isAdmin).toBe(true);
    expect(body.linked).toBeNull();
  });

  it("returns the linked player data for a seeded player", async () => {
    await seedFriend("85.248.12.34");
    const row = await getPlayerByMcName(env.DB, "Samo_Nozky");
    await updatePlayerIpState(
      env.DB,
      "Samo_Nozky",
      { ipv4: "85.248.12.34", ipv6: "2001:db8:1:2::10", ipUpdatedAt: ISO_NOW },
      ISO_NOW,
    );

    const app = makeTestApp();
    const res = await app.request(
      `${BASE}/api/me`,
      { headers: { Cookie: await authCookie(FRIEND_ID) } },
      env,
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as MeBody;
    expect(body.isAdmin).toBe(false);
    expect(body.linked).toEqual({
      mcName: "Samo_Nozky",
      ipv4: "85.248.12.34",
      ipv6: "2001:db8:1:2::10",
      ipUpdatedAt: ISO_NOW,
      linkedAt: row!.created_at,
    });
  });

  it("treats a damaged session cookie as unauthenticated", async () => {
    const app = makeTestApp();
    const res = await app.request(
      `${BASE}/api/me`,
      { headers: { Cookie: `${SESSION_COOKIE_NAME}=garbage` } },
      env,
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      authenticated: false,
      isAdmin: false,
      linked: null,
      config: PUBLIC_CONFIG,
    });
  });
});

describe("POST /api/ip", () => {
  it("uses the observed IPv4 and ignores a different claimed IPv4", async () => {
    await seedFriend();
    const app = makeTestApp();
    const res = await postIp(
      app,
      await authCookie(FRIEND_ID),
      { ipv4: "1.2.3.4" },
      { "CF-Connecting-IP": "85.248.12.34" },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = (await res.json()) as IpBody;
    expect(body).toEqual({
      ipv4: "85.248.12.34",
      ipv6: null,
      ipUpdatedAt: ISO_NOW,
    });
    expect("warning" in body).toBe(false);

    const row = await getPlayerByDiscordId(env.DB, FRIEND_ID);
    expect(row!.ipv4).toBe("85.248.12.34");
    expect(row!.ipv6).toBeNull();
    expect(row!.ip_updated_at).toBe(ISO_NOW);
    expect(row!.updated_at).toBe(ISO_NOW);
  });

  it("stores both observed IPv6 and the claimed IPv4", async () => {
    await seedFriend();
    const app = makeTestApp();
    const res = await postIp(
      app,
      await authCookie(FRIEND_ID),
      { ipv4: "85.248.12.34" },
      { "CF-Connecting-IP": "2001:db8:1:2::10" },
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as IpBody;
    expect(body).toEqual({
      ipv4: "85.248.12.34",
      ipv6: "2001:db8:1:2::10",
      ipUpdatedAt: ISO_NOW,
    });
    expect("warning" in body).toBe(false);

    const row = await getPlayerByDiscordId(env.DB, FRIEND_ID);
    expect(row!.ipv4).toBe("85.248.12.34");
    expect(row!.ipv6).toBe("2001:db8:1:2::10");
    expect(row!.ip_updated_at).toBe(ISO_NOW);
  });

  it("falls back to the claimed IPv4 when CF-Connecting-IP is absent", async () => {
    await seedFriend();
    const app = makeTestApp();
    const res = await postIp(app, await authCookie(FRIEND_ID), { ipv4: "85.248.12.34" });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ipv4: "85.248.12.34",
      ipv6: null,
      ipUpdatedAt: ISO_NOW,
    });
    const row = await getPlayerByDiscordId(env.DB, FRIEND_ID);
    expect(row!.ipv4).toBe("85.248.12.34");
  });

  it("warns about missing IPv4 when only observed IPv6 is known and no IPv4 exists", async () => {
    await seedFriend();
    const app = makeTestApp();
    const res = await postIp(
      app,
      await authCookie(FRIEND_ID),
      {},
      { "CF-Connecting-IP": "2001:db8::10" },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ipv4: null,
      ipv6: "2001:db8::10",
      ipUpdatedAt: ISO_NOW,
      warning: "ipv4_unknown",
    });
    const row = await getPlayerByDiscordId(env.DB, FRIEND_ID);
    expect(row!.ipv4).toBeNull();
    expect(row!.ipv6).toBe("2001:db8::10");
  });

  it("keeps the previous IPv4 and updates IPv6 when the IPv4 lookup is unavailable", async () => {
    await seedFriend("85.248.12.34");
    const app = makeTestApp();
    const res = await postIp(
      app,
      await authCookie(FRIEND_ID),
      {},
      { "CF-Connecting-IP": "2001:db8::99" },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ipv4: "85.248.12.34",
      ipv6: "2001:db8::99",
      ipUpdatedAt: ISO_NOW,
      warning: "ipv4_unknown",
    });
    const row = await getPlayerByDiscordId(env.DB, FRIEND_ID);
    expect(row!.ipv4).toBe("85.248.12.34");
    expect(row!.ipv6).toBe("2001:db8::99");
    expect(row!.ip_updated_at).toBe(ISO_NOW);
  });

  it("rejects an invalid claimed IPv4 with invalid_ip and leaves the row unchanged", async () => {
    await seedFriend("85.248.12.34");
    const app = makeTestApp();
    const res = await postIp(app, await authCookie(FRIEND_ID), { ipv4: "999.1.1.1" });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "invalid_ip",
      message: "That doesn't look like a valid IP address. Example: 85.248.12.34.",
    });
    const row = await getPlayerByDiscordId(env.DB, FRIEND_ID);
    expect(row!.ipv4).toBe("85.248.12.34");
    expect(row!.ip_updated_at).toBe(SEED_NOW);
  });

  it("rejects malformed JSON with invalid_request", async () => {
    await seedFriend();
    const app = makeTestApp();
    const res = await postIp(app, await authCookie(FRIEND_ID), "{not json");

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "invalid_request",
      message: "The request is malformed.",
    });
  });

  it("requires an authenticated session", async () => {
    await seedFriend();
    const app = makeTestApp();
    const res = await postIp(
      app,
      null,
      { ipv4: "85.248.12.34" },
      { "CF-Connecting-IP": "85.248.12.34" },
    );

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: "unauthorized",
      message: "Sign in with Discord.",
    });
  });

  it("returns 401 for a damaged session cookie", async () => {
    await seedFriend();
    const app = makeTestApp();
    const res = await postIp(
      app,
      `${SESSION_COOKIE_NAME}=garbage`,
      { ipv4: "85.248.12.34" },
    );

    expect(res.status).toBe(401);
    expect(((await res.json()) as ErrorBody).error).toBe("unauthorized");
  });

  it("returns 403 not_linked for an authenticated user without a player row", async () => {
    const app = makeTestApp();
    const res = await postIp(
      app,
      await authCookie(FRIEND_ID),
      { ipv4: "85.248.12.34" },
    );

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "not_linked",
      message: "This Discord account isn't linked to a Minecraft username yet.",
    });
  });

  it("rejects non-JSON content types with 415", async () => {
    await seedFriend("85.248.12.34");
    const app = makeTestApp();
    const res = await app.request(
      `${BASE}/api/ip`,
      {
        method: "POST",
        headers: {
          "Content-Type": "text/plain",
          Cookie: await authCookie(FRIEND_ID),
        },
        body: JSON.stringify({ ipv4: "1.2.3.4" }),
      },
      env,
    );

    expect(res.status).toBe(415);
    expect(await res.json()).toEqual({
      error: "unsupported_media_type",
      message: "Invalid request format.",
    });
    const row = await getPlayerByDiscordId(env.DB, FRIEND_ID);
    expect(row!.ipv4).toBe("85.248.12.34");
  });

  it("rejects cross-origin mutations with 403 and leaves the IP unchanged", async () => {
    await seedFriend("85.248.12.34");
    const app = makeTestApp();
    const res = await postIp(
      app,
      await authCookie(FRIEND_ID),
      { ipv4: "1.2.3.4" },
      { Origin: "https://evil.example", "CF-Connecting-IP": "85.248.12.35" },
    );

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "forbidden",
      message: "The request was rejected.",
    });
    const row = await getPlayerByDiscordId(env.DB, FRIEND_ID);
    expect(row!.ipv4).toBe("85.248.12.34");
  });

  it("accepts a same-origin mutation with a JSON body", async () => {
    await seedFriend();
    const app = makeTestApp();
    const res = await postIp(
      app,
      await authCookie(FRIEND_ID),
      { ipv4: "85.248.12.34" },
      { Origin: BASE },
    );

    expect(res.status).toBe(200);
    const row = await getPlayerByDiscordId(env.DB, FRIEND_ID);
    expect(row!.ipv4).toBe("85.248.12.34");
  });
});

describe("POST /auth/logout", () => {
  it("clears the session cookie and returns ok", async () => {
    const app = makeTestApp();
    const res = await app.request(
      `${BASE}/auth/logout`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: await authCookie(FRIEND_ID),
        },
        body: "{}",
      },
      env,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: true });
    const cleared = allSetCookies(res).find((cookie) =>
      cookie.startsWith(`${SESSION_COOKIE_NAME}=`),
    );
    expect(cleared).toBeDefined();
    expect(cleared).toContain(`${SESSION_COOKIE_NAME}=;`);
    expect(cleared).toMatch(/Max-Age=0/i);
    expect(cleared).toContain("Path=/");
  });

  it("rejects cross-origin logout with 403", async () => {
    const app = makeTestApp();
    const res = await app.request(
      `${BASE}/auth/logout`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
          Cookie: await authCookie(FRIEND_ID),
        },
        body: "{}",
      },
      env,
    );

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "forbidden",
      message: "The request was rejected.",
    });
    expect(
      allSetCookies(res).some((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`)),
    ).toBe(false);
  });

  it("rejects non-JSON logout with 415", async () => {
    const app = makeTestApp();
    const res = await app.request(
      `${BASE}/auth/logout`,
      {
        method: "POST",
        headers: {
          "Content-Type": "text/plain",
          Cookie: await authCookie(FRIEND_ID),
        },
        body: "{}",
      },
      env,
    );

    expect(res.status).toBe(415);
    expect(((await res.json()) as ErrorBody).error).toBe("unsupported_media_type");
  });
});
