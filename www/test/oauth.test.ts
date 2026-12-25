import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OAUTH_STATE_COOKIE, decodeOAuthState, type DiscordUser } from "../src/auth";
import { createPlayer, getPlayerByDiscordId } from "../src/db";
import {
  BASE,
  FRIEND_ID,
  allSetCookies,
  cookieValue,
  makeApp,
  mockDiscordFetch,
  resetPlayers,
} from "./helpers";

const FIXED_NOW = Date.parse("2026-12-25T10:00:00.000Z");
const ISO_NOW = new Date(FIXED_NOW).toISOString();
const SESSION_COOKIE_NAME = "medovnik_session";

interface MeBody {
  authenticated: boolean;
  user: { id: string; username: string; displayName: string; avatarUrl: string | null };
  isAdmin: boolean;
  linked: { mcName: string } | null;
}

const FRIEND_USER: DiscordUser = {
  id: FRIEND_ID,
  username: "samo",
  displayName: "Samo",
  avatarUrl: `https://cdn.discordapp.com/avatars/${FRIEND_ID}/avatarhash.png?size=128`,
};

function requestUrl(input: RequestInfo | URL): string {
  return typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
}

beforeEach(async () => {
  await resetPlayers(env.DB);
});

describe("GET /auth/login", () => {
  it("redirects to Discord with a state cookie and a safe next target", async () => {
    const app = makeApp();
    const res = await app.request(`${BASE}/auth/login?next=/admin`, {}, env);

    expect(res.status).toBe(302);
    const location = res.headers.get("Location");
    expect(location).toBeTruthy();
    expect(location!.startsWith("https://discord.com/oauth2/authorize?")).toBe(true);
    expect(location).toContain("client_id=123456789012345678");
    expect(location).toContain("scope=identify");
    expect(location).toContain("redirect_uri=http%3A%2F%2Flocalhost%3A8787%2Fauth%2Fcallback");
    expect(location).toContain("state=");

    const params = new URL(location!).searchParams;
    expect(params.get("client_id")).toBe("123456789012345678");
    expect(params.get("response_type")).toBe("code");
    expect(params.get("redirect_uri")).toBe(`${BASE}/auth/callback`);
    expect(params.get("scope")).toBe("identify");
    const state = params.get("state");
    expect(state).toMatch(/^[0-9a-f]{64}$/);

    const stateCookie = allSetCookies(res).find((cookie) =>
      cookie.startsWith(`${OAUTH_STATE_COOKIE}=`),
    );
    expect(stateCookie).toBeDefined();
    expect(stateCookie).toContain("HttpOnly");
    expect(stateCookie).toContain("SameSite=Lax");
    expect(stateCookie).toContain("Path=/auth");
    expect(stateCookie).toContain("Max-Age=600");
    expect(stateCookie).not.toContain("Secure");

    const decoded = decodeOAuthState(cookieValue(res, OAUTH_STATE_COOKIE));
    expect(decoded).not.toBeNull();
    expect(decoded!.state).toBe(state);
    expect(decoded!.next).toBe("/admin");
  });

  it("falls back to /app for an untrusted next value", async () => {
    const app = makeApp();
    const res = await app.request(
      `${BASE}/auth/login?next=${encodeURIComponent("https://evil.example")}`,
      {},
      env,
    );

    expect(res.status).toBe(302);
    const decoded = decodeOAuthState(cookieValue(res, OAUTH_STATE_COOKIE));
    expect(decoded).not.toBeNull();
    expect(decoded!.next).toBe("/app");
  });
});

describe("GET /auth/callback", () => {
  it("exchanges the code, sets a session cookie, and redirects to next", async () => {
    const fetchMock = mockDiscordFetch(FRIEND_USER);
    const app = makeApp({ fetch: fetchMock, now: () => FIXED_NOW });

    const login = await app.request(`${BASE}/auth/login?next=/admin`, {}, env);
    const state = new URL(login.headers.get("Location")!).searchParams.get("state")!;
    const encodedState = cookieValue(login, OAUTH_STATE_COOKIE)!;

    const res = await app.request(
      `${BASE}/auth/callback?code=abc&state=${state}`,
      { headers: { Cookie: `${OAUTH_STATE_COOKIE}=${encodedState}` } },
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/admin");

    const cookies = allSetCookies(res);
    const sessionCookie = cookies.find((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`));
    expect(sessionCookie).toBeDefined();
    expect(sessionCookie).toContain(`${SESSION_COOKIE_NAME}=v1.`);
    expect(sessionCookie).toContain("HttpOnly");
    expect(sessionCookie).toContain("SameSite=Lax");
    expect(sessionCookie).toContain("Path=/");
    expect(sessionCookie).toContain("Max-Age=2592000");
    expect(sessionCookie).not.toContain("Secure");

    const clearedState = cookies.find((cookie) =>
      cookie.startsWith(`${OAUTH_STATE_COOKIE}=`),
    );
    expect(clearedState).toBeDefined();
    expect(clearedState).toContain(`${OAUTH_STATE_COOKIE}=;`);
    expect(clearedState).toContain("Path=/auth");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [tokenInput, tokenInit] = fetchMock.mock.calls[0];
    expect(requestUrl(tokenInput)).toBe("https://discord.com/api/oauth2/token");
    expect(tokenInit?.method).toBe("POST");
    expect(new Headers(tokenInit?.headers).get("Content-Type")).toContain(
      "application/x-www-form-urlencoded",
    );
    const form = new URLSearchParams(String(tokenInit?.body));
    expect(form.get("client_id")).toBe("123456789012345678");
    expect(form.get("client_secret")).toBe("test-discord-secret");
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("code")).toBe("abc");
    expect(form.get("redirect_uri")).toBe(`${BASE}/auth/callback`);

    const [userInput, userInit] = fetchMock.mock.calls[1];
    expect(requestUrl(userInput)).toBe("https://discord.com/api/v10/users/@me");
    expect(new Headers(userInit?.headers).get("Authorization")).toBe("Bearer test-access-token");

    const sessionToken = cookieValue(res, SESSION_COOKIE_NAME)!;
    const me = await app.request(
      `${BASE}/api/me`,
      { headers: { Cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` } },
      env,
    );
    expect(me.status).toBe(200);
    const meBody = (await me.json()) as MeBody;
    expect(meBody.authenticated).toBe(true);
    expect(meBody.user.id).toBe(FRIEND_ID);
    expect(meBody.user.username).toBe("samo");
    expect(meBody.user.displayName).toBe("Samo");
    expect(meBody.user.avatarUrl).toBe(FRIEND_USER.avatarUrl);
    expect(meBody.linked).toBeNull();
  });

  it("redirects to /app?auth_error=1 when the state does not match", async () => {
    const fetchMock = mockDiscordFetch(FRIEND_USER);
    const app = makeApp({ fetch: fetchMock, now: () => FIXED_NOW });

    const login = await app.request(`${BASE}/auth/login`, {}, env);
    const encodedState = cookieValue(login, OAUTH_STATE_COOKIE)!;

    const res = await app.request(
      `${BASE}/auth/callback?code=abc&state=wrong`,
      { headers: { Cookie: `${OAUTH_STATE_COOKIE}=${encodedState}` } },
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/app?auth_error=1");
    expect(
      allSetCookies(res).some((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`)),
    ).toBe(false);
    expect(cookieValue(res, OAUTH_STATE_COOKIE)).toBe("");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("redirects to /app?auth_error=1 when the state cookie is missing or corrupt", async () => {
    const fetchMock = mockDiscordFetch(FRIEND_USER);
    const app = makeApp({ fetch: fetchMock, now: () => FIXED_NOW });

    for (const cookie of [undefined, `${OAUTH_STATE_COOKIE}=not-json`]) {
      const headers: Record<string, string> = {};
      if (cookie !== undefined) headers.Cookie = cookie;
      const res = await app.request(
        `${BASE}/auth/callback?code=abc&state=0000`,
        { headers },
        env,
      );
      expect(res.status).toBe(302);
      expect(res.headers.get("Location")).toBe("/app?auth_error=1");
      expect(
        allSetCookies(res).some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`)),
      ).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });

  it("redirects to /app?auth_error=1 when Discord returns an error", async () => {
    const fetchMock = mockDiscordFetch(FRIEND_USER);
    const app = makeApp({ fetch: fetchMock, now: () => FIXED_NOW });

    const res = await app.request(`${BASE}/auth/callback?error=access_denied`, {}, env);

    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/app?auth_error=1");
    expect(
      allSetCookies(res).some((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`)),
    ).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("redirects to /app?auth_error=1 when the code exchange fails", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response("bad request", { status: 400 }));
    const app = makeApp({ fetch: fetchMock, now: () => FIXED_NOW });

    const login = await app.request(`${BASE}/auth/login`, {}, env);
    const state = new URL(login.headers.get("Location")!).searchParams.get("state")!;
    const encodedState = cookieValue(login, OAUTH_STATE_COOKIE)!;

    const res = await app.request(
      `${BASE}/auth/callback?code=abc&state=${state}`,
      { headers: { Cookie: `${OAUTH_STATE_COOKIE}=${encodedState}` } },
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/app?auth_error=1");
    expect(
      allSetCookies(res).some((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`)),
    ).toBe(false);
    expect(cookieValue(res, OAUTH_STATE_COOKIE)).toBe("");
  });

  it("redirects to /app?auth_error=1 when Discord returns an invalid user id", async () => {
    const fetchMock = mockDiscordFetch({ ...FRIEND_USER, id: "@samo" });
    const app = makeApp({ fetch: fetchMock, now: () => FIXED_NOW });

    const login = await app.request(`${BASE}/auth/login`, {}, env);
    const state = new URL(login.headers.get("Location")!).searchParams.get("state")!;
    const encodedState = cookieValue(login, OAUTH_STATE_COOKIE)!;

    const res = await app.request(
      `${BASE}/auth/callback?code=abc&state=${state}`,
      { headers: { Cookie: `${OAUTH_STATE_COOKIE}=${encodedState}` } },
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/app?auth_error=1");
    expect(
      allSetCookies(res).some((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`)),
    ).toBe(false);
  });

  it("updates the Discord snapshot and last login for an existing player", async () => {
    await createPlayer(env.DB, {
      mcName: "Samo_Nozky",
      discordId: FRIEND_ID,
      ipv4: null,
      now: "2026-01-01T00:00:00.000Z",
    });

    const fetchMock = mockDiscordFetch(FRIEND_USER);
    const app = makeApp({ fetch: fetchMock, now: () => FIXED_NOW });

    const login = await app.request(`${BASE}/auth/login`, {}, env);
    const state = new URL(login.headers.get("Location")!).searchParams.get("state")!;
    const encodedState = cookieValue(login, OAUTH_STATE_COOKIE)!;

    const res = await app.request(
      `${BASE}/auth/callback?code=abc&state=${state}`,
      { headers: { Cookie: `${OAUTH_STATE_COOKIE}=${encodedState}` } },
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/app");

    const row = await getPlayerByDiscordId(env.DB, FRIEND_ID);
    expect(row).not.toBeNull();
    expect(row!.discord_username).toBe("samo");
    expect(row!.discord_display_name).toBe("Samo");
    expect(row!.discord_avatar).toBe("avatarhash");
    expect(row!.last_login_at).toBe(ISO_NOW);

    const sessionToken = cookieValue(res, SESSION_COOKIE_NAME)!;
    const me = await app.request(
      `${BASE}/api/me`,
      { headers: { Cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` } },
      env,
    );
    const meBody = (await me.json()) as MeBody;
    expect(meBody.linked!.mcName).toBe("Samo_Nozky");
  });

  it("falls back to the username when global_name is missing and has no avatar", async () => {
    const user: DiscordUser = {
      id: FRIEND_ID,
      username: "samo",
      displayName: "",
      avatarUrl: null,
    };
    const fetchMock = mockDiscordFetch(user);
    const app = makeApp({ fetch: fetchMock, now: () => FIXED_NOW });

    const login = await app.request(`${BASE}/auth/login`, {}, env);
    const state = new URL(login.headers.get("Location")!).searchParams.get("state")!;
    const encodedState = cookieValue(login, OAUTH_STATE_COOKIE)!;
    const res = await app.request(
      `${BASE}/auth/callback?code=abc&state=${state}`,
      { headers: { Cookie: `${OAUTH_STATE_COOKIE}=${encodedState}` } },
      env,
    );

    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/app");
    const sessionToken = cookieValue(res, SESSION_COOKIE_NAME)!;
    const me = await app.request(
      `${BASE}/api/me`,
      { headers: { Cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` } },
      env,
    );
    const meBody = (await me.json()) as MeBody;
    expect(meBody.user.displayName).toBe("samo");
    expect(meBody.user.avatarUrl).toBeNull();
  });
});
