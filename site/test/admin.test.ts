import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import {
  ADMIN_ID,
  BASE,
  FRIEND_ID,
  cookieFor,
  makeApp,
  resetPlayers,
} from "./helpers";

const FIXED_NOW = Date.parse("2026-12-25T10:00:00.000Z");
const FIXED_NOW_SECONDS = Math.floor(FIXED_NOW / 1000);
const ISO_NOW = new Date(FIXED_NOW).toISOString();

const INVALID_MC_NAME_MESSAGE = "Minecraft username must be 3–16 characters (letters, numbers, underscore).";
const INVALID_DISCORD_ID_MESSAGE = "Discord ID is the numeric account ID (17–20 digits), not a name with @.";
const INVALID_IP_MESSAGE = "That doesn't look like a valid IP address. Example: 85.248.12.34.";
const INVALID_REQUEST_MESSAGE = "The request is malformed.";
const NICK_TAKEN_MESSAGE = "This Minecraft username is already linked to another account.";
const NOT_FOUND_MESSAGE = "That player is no longer on the list.";
const UNAUTHORIZED_MESSAGE = "Sign in with Discord.";
const FORBIDDEN_MESSAGE = "This page is for the admin only.";
const CSRF_FORBIDDEN_MESSAGE = "The request was rejected.";
const UNSUPPORTED_MEDIA_TYPE_MESSAGE = "Invalid request format.";
const SERVER_ERROR_MESSAGE = "Something went wrong. Please try again.";

interface PlayerDto {
  mcName: string;
  discordId: string;
  discordUsername: string | null;
  discordDisplayName: string | null;
  discordAvatarUrl: string | null;
  ipv4: string | null;
  ipv6: string | null;
  ipUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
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

async function adminCookie(): Promise<string> {
  return authCookie(ADMIN_ID);
}

function expectNoStore(res: Response): void {
  expect(res.headers.get("Cache-Control")).toBe("no-store");
}

function envWithInsertError(message: string): Env {
  const db = new Proxy(env.DB, {
    get(target, prop, receiver) {
      if (prop === "prepare") {
        return (sql: string) => {
          if (sql.trimStart().toUpperCase().startsWith("INSERT")) {
            return {
              bind() {
                return {
                  async run() {
                    throw new Error(message);
                  },
                };
              },
            };
          }
          return target.prepare(sql);
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as D1Database;
  return { ...env, DB: db } as Env;
}

function adminRequest(
  app: ReturnType<typeof makeTestApp>,
  method: string,
  path: string,
  options: { cookie?: string | null; body?: unknown; headers?: Record<string, string> } = {},
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...options.headers,
  };
  if (options.cookie !== undefined && options.cookie !== null) {
    headers.Cookie = options.cookie;
  }
  const init: RequestInit = { method, headers };
  if (method !== "GET") {
    init.body =
      typeof options.body === "string" ? options.body : JSON.stringify(options.body ?? {});
  }
  return app.request(`${BASE}${path}`, init, env);
}

async function createSamo(
  app: ReturnType<typeof makeTestApp>,
): Promise<PlayerDto> {
  const res = await adminRequest(app, "POST", "/api/admin/players", {
    cookie: await adminCookie(),
    body: { mcName: "Samo_Nozky", discordId: "284917305612345678" },
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { player: PlayerDto };
  return body.player;
}

beforeEach(async () => {
  await resetPlayers(env.DB);
});

describe("admin authorization", () => {
  it("returns 401 unauthorized without a session cookie", async () => {
    const app = makeTestApp();
    const res = await adminRequest(app, "GET", "/api/admin/players");

    expect(res.status).toBe(401);
    expectNoStore(res);
    expect(await res.json()).toEqual({
      error: "unauthorized",
      message: UNAUTHORIZED_MESSAGE,
    });
  });

  it("returns 403 forbidden for a non-admin session", async () => {
    const app = makeTestApp();
    const res = await adminRequest(app, "GET", "/api/admin/players", {
      cookie: await authCookie(FRIEND_ID),
    });

    expect(res.status).toBe(403);
    expectNoStore(res);
    expect(await res.json()).toEqual({
      error: "forbidden",
      message: FORBIDDEN_MESSAGE,
    });
  });

  it("returns an empty player list for an admin session", async () => {
    const app = makeTestApp();
    const res = await adminRequest(app, "GET", "/api/admin/players", {
      cookie: await adminCookie(),
    });

    expect(res.status).toBe(200);
    expectNoStore(res);
    expect(await res.json()).toEqual({ players: [] });
  });

  it("rejects a damaged session cookie with 401", async () => {
    const app = makeTestApp();
    const res = await adminRequest(app, "GET", "/api/admin/players", {
      cookie: "medovnik_session=garbage",
    });

    expect(res.status).toBe(401);
    expect(((await res.json()) as ErrorBody).error).toBe("unauthorized");
  });
});

describe("POST /api/admin/players", () => {
  it("creates a player without an IP and lists it", async () => {
    const app = makeTestApp();
    const res = await adminRequest(app, "POST", "/api/admin/players", {
      cookie: await adminCookie(),
      body: { mcName: "Samo_Nozky", discordId: "284917305612345678" },
    });

    expect(res.status).toBe(201);
    expectNoStore(res);
    const body = (await res.json()) as { player: PlayerDto };
    expect(body.player).toMatchObject({
      mcName: "Samo_Nozky",
      discordId: "284917305612345678",
      ipv4: null,
      ipv6: null,
      ipUpdatedAt: null,
      createdAt: ISO_NOW,
    });
    expect(Number.isNaN(Date.parse(body.player.createdAt))).toBe(false);

    const list = await adminRequest(app, "GET", "/api/admin/players", {
      cookie: await adminCookie(),
    });
    expect(list.status).toBe(200);
    const listBody = (await list.json()) as { players: PlayerDto[] };
    expect(listBody.players).toHaveLength(1);
    expect(listBody.players[0].mcName).toBe("Samo_Nozky");
  });

  it("creates a player with an IPv4 address and sets ipUpdatedAt", async () => {
    const app = makeTestApp();
    const res = await adminRequest(app, "POST", "/api/admin/players", {
      cookie: await adminCookie(),
      body: {
        mcName: "Kubo",
        discordId: "471829305612345678",
        ipv4: "78.98.45.201",
      },
    });

    expect(res.status).toBe(201);
    const body = (await res.json()) as { player: PlayerDto };
    expect(body.player.ipv4).toBe("78.98.45.201");
    expect(body.player.ipUpdatedAt).not.toBeNull();
    expect(body.player.ipUpdatedAt).toBe(ISO_NOW);
  });

  it("returns 409 nick_taken for a case-insensitive duplicate nick", async () => {
    const app = makeTestApp();
    await createSamo(app);

    const res = await adminRequest(app, "POST", "/api/admin/players", {
      cookie: await adminCookie(),
      body: { mcName: "samo_nozky", discordId: "592038305612345678" },
    });

    expect(res.status).toBe(409);
    expectNoStore(res);
    expect(await res.json()).toEqual({
      error: "nick_taken",
      message: NICK_TAKEN_MESSAGE,
    });
  });

  it("returns 409 discord_taken naming the existing nick", async () => {
    const app = makeTestApp();
    await createSamo(app);

    const res = await adminRequest(app, "POST", "/api/admin/players", {
      cookie: await adminCookie(),
      body: { mcName: "Druhy", discordId: "284917305612345678" },
    });

    expect(res.status).toBe(409);
    expectNoStore(res);
    const body = (await res.json()) as ErrorBody;
    expect(body.error).toBe("discord_taken");
    expect(body.message).toContain("Samo_Nozky");
    expect(body.message).toBe("This Discord account is already linked to the nick Samo_Nozky.");
  });

  it("validates mcName, discordId and ipv4", async () => {
    const app = makeTestApp();
    const cookie = await adminCookie();

    const badNick = await adminRequest(app, "POST", "/api/admin/players", {
      cookie,
      body: { mcName: "bad-name", discordId: "284917305612345678" },
    });
    expect(badNick.status).toBe(400);
    expect(await badNick.json()).toEqual({
      error: "invalid_mc_name",
      message: INVALID_MC_NAME_MESSAGE,
    });

    const badDiscord = await adminRequest(app, "POST", "/api/admin/players", {
      cookie,
      body: { mcName: "Samo_Nozky", discordId: "@samo" },
    });
    expect(badDiscord.status).toBe(400);
    expect(await badDiscord.json()).toEqual({
      error: "invalid_discord_id",
      message: INVALID_DISCORD_ID_MESSAGE,
    });

    const badIp = await adminRequest(app, "POST", "/api/admin/players", {
      cookie,
      body: {
        mcName: "Samo_Nozky",
        discordId: "284917305612345678",
        ipv4: "1.2.3",
      },
    });
    expect(badIp.status).toBe(400);
    expect(await badIp.json()).toEqual({
      error: "invalid_ip",
      message: INVALID_IP_MESSAGE,
    });
  });

  it("returns 400 invalid_request for a malformed body", async () => {
    const app = makeTestApp();
    const res = await adminRequest(app, "POST", "/api/admin/players", {
      cookie: await adminCookie(),
      body: "{not json",
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "invalid_request",
      message: INVALID_REQUEST_MESSAGE,
    });
  });

  it("maps D1 unique-constraint failures from the insert race to 409", async () => {
    const app = makeTestApp();
    const uniqueEnv = envWithInsertError(
      "D1_ERROR: UNIQUE constraint failed: players.mc_name: SQLITE_CONSTRAINT",
    );
    const res = await app.request(
      `${BASE}/api/admin/players`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: await adminCookie(),
        },
        body: JSON.stringify({ mcName: "Samo_Nozky", discordId: "284917305612345678" }),
      },
      uniqueEnv,
    );

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "nick_taken",
      message: NICK_TAKEN_MESSAGE,
    });
  });

  it("surfaces non-unique DB failures as 500 server_error without leaking details", async () => {
    const app = makeTestApp();
    const internalMessage = "D1_ERROR: simulated database failure";
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await app.request(
        `${BASE}/api/admin/players`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: await adminCookie(),
          },
          body: JSON.stringify({ mcName: "Samo_Nozky", discordId: "284917305612345678" }),
        },
        envWithInsertError(internalMessage),
      );

      expect(res.status).toBe(500);
      expectNoStore(res);
      const raw = await res.text();
      expect(raw).not.toContain("simulated database failure");
      expect(JSON.parse(raw)).toEqual({
        error: "server_error",
        message: SERVER_ERROR_MESSAGE,
      });
      expect(errorSpy).toHaveBeenCalledWith("request error:", internalMessage);
    } finally {
      errorSpy.mockRestore();
    }

    const list = await adminRequest(app, "GET", "/api/admin/players", {
      cookie: await adminCookie(),
    });
    expect(await list.json()).toEqual({ players: [] });
  });
});

describe("PATCH /api/admin/players/:mcName", () => {
  it("updates ipv4 and ipUpdatedAt, then clears it with null", async () => {
    const app = makeTestApp();
    await createSamo(app);
    const cookie = await adminCookie();

    const setRes = await adminRequest(app, "PATCH", "/api/admin/players/Samo_Nozky", {
      cookie,
      body: { ipv4: "85.248.12.34" },
    });
    expect(setRes.status).toBe(200);
    expectNoStore(setRes);
    const setBody = (await setRes.json()) as { player: PlayerDto };
    expect(setBody.player.ipv4).toBe("85.248.12.34");
    expect(setBody.player.ipUpdatedAt).not.toBeNull();
    expect(setBody.player.ipUpdatedAt).toBe(ISO_NOW);

    const clearRes = await adminRequest(app, "PATCH", "/api/admin/players/Samo_Nozky", {
      cookie,
      body: { ipv4: null },
    });
    expect(clearRes.status).toBe(200);
    const clearBody = (await clearRes.json()) as { player: PlayerDto };
    expect(clearBody.player.ipv4).toBeNull();
  });

  it("returns 400 invalid_ip for an invalid address", async () => {
    const app = makeTestApp();
    await createSamo(app);

    const res = await adminRequest(app, "PATCH", "/api/admin/players/Samo_Nozky", {
      cookie: await adminCookie(),
      body: { ipv4: "nope" },
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "invalid_ip",
      message: INVALID_IP_MESSAGE,
    });
  });

  it("returns 400 invalid_request when ipv4 is missing", async () => {
    const app = makeTestApp();
    await createSamo(app);

    const res = await adminRequest(app, "PATCH", "/api/admin/players/Samo_Nozky", {
      cookie: await adminCookie(),
      body: {},
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "invalid_request",
      message: INVALID_REQUEST_MESSAGE,
    });
  });

  it("returns 404 not_found for an unknown nick", async () => {
    const app = makeTestApp();
    const res = await adminRequest(app, "PATCH", "/api/admin/players/Neznamy", {
      cookie: await adminCookie(),
      body: { ipv4: "85.248.12.34" },
    });

    expect(res.status).toBe(404);
    expectNoStore(res);
    expect(await res.json()).toEqual({
      error: "not_found",
      message: NOT_FOUND_MESSAGE,
    });
  });
});

describe("DELETE /api/admin/players/:mcName", () => {
  it("removes the player and returns 404 on a second delete", async () => {
    const app = makeTestApp();
    await createSamo(app);
    const cookie = await adminCookie();

    const res = await adminRequest(app, "DELETE", "/api/admin/players/Samo_Nozky", {
      cookie,
    });
    expect(res.status).toBe(200);
    expectNoStore(res);
    expect(await res.json()).toEqual({ ok: true });

    const list = await adminRequest(app, "GET", "/api/admin/players", { cookie });
    expect(await list.json()).toEqual({ players: [] });

    const second = await adminRequest(app, "DELETE", "/api/admin/players/Samo_Nozky", {
      cookie,
    });
    expect(second.status).toBe(404);
    expect(await second.json()).toEqual({
      error: "not_found",
      message: NOT_FOUND_MESSAGE,
    });
  });
});

describe("admin CSRF and content-type guards", () => {
  it("rejects a cross-origin admin POST with 403 and leaves players unchanged", async () => {
    const app = makeTestApp();
    await createSamo(app);

    const res = await adminRequest(app, "POST", "/api/admin/players", {
      cookie: await adminCookie(),
      headers: { Origin: "https://evil.example" },
      body: { mcName: "Druhy", discordId: "592038305612345678" },
    });

    expect(res.status).toBe(403);
    expectNoStore(res);
    expect(await res.json()).toEqual({
      error: "forbidden",
      message: CSRF_FORBIDDEN_MESSAGE,
    });

    const list = await adminRequest(app, "GET", "/api/admin/players", {
      cookie: await adminCookie(),
    });
    const listBody = (await list.json()) as { players: PlayerDto[] };
    expect(listBody.players).toHaveLength(1);
  });

  it("rejects cross-origin PATCH and DELETE requests", async () => {
    const app = makeTestApp();
    await createSamo(app);
    const cookie = await adminCookie();

    const patch = await adminRequest(app, "PATCH", "/api/admin/players/Samo_Nozky", {
      cookie,
      headers: { Origin: "https://evil.example" },
      body: { ipv4: "85.248.12.34" },
    });
    expect(patch.status).toBe(403);
    expect(((await patch.json()) as ErrorBody).error).toBe("forbidden");

    const del = await adminRequest(app, "DELETE", "/api/admin/players/Samo_Nozky", {
      cookie,
      headers: { Origin: "https://evil.example" },
    });
    expect(del.status).toBe(403);
    expect(((await del.json()) as ErrorBody).error).toBe("forbidden");

    const list = await adminRequest(app, "GET", "/api/admin/players", { cookie });
    const listBody = (await list.json()) as { players: PlayerDto[] };
    expect(listBody.players).toHaveLength(1);
    expect(listBody.players[0].ipv4).toBeNull();
  });

  it("rejects non-JSON content types with 415", async () => {
    const app = makeTestApp();
    const res = await adminRequest(app, "POST", "/api/admin/players", {
      cookie: await adminCookie(),
      headers: { "Content-Type": "text/plain" },
      body: { mcName: "Samo_Nozky", discordId: "284917305612345678" },
    });

    expect(res.status).toBe(415);
    expectNoStore(res);
    expect(await res.json()).toEqual({
      error: "unsupported_media_type",
      message: UNSUPPORTED_MEDIA_TYPE_MESSAGE,
    });

    const list = await adminRequest(app, "GET", "/api/admin/players", {
      cookie: await adminCookie(),
    });
    expect(await list.json()).toEqual({ players: [] });
  });

  it("accepts a same-origin mutation with a JSON body", async () => {
    const app = makeTestApp();
    const res = await adminRequest(app, "POST", "/api/admin/players", {
      cookie: await adminCookie(),
      headers: { Origin: BASE },
      body: { mcName: "Samo_Nozky", discordId: "284917305612345678" },
    });

    expect(res.status).toBe(201);
  });
});
