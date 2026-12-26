import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPlayer } from "../src/db";
import type { Env } from "../src/env";
import { ADMIN_ID, BASE, FRIEND_ID, OTHER_ID, cookieFor, makeApp, resetPlayers } from "./helpers";

const SEED_NOW = "2026-01-01T00:00:00.000Z";
const ZOMBIE_ID = "400000000000000004";
const STATUS_URL = "https://api.mcstatus.io/v2/status/java/mc.example.test";

function requestUrl(input: RequestInfo | URL): string {
  return typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function upstreamFetch(handler: (url: string) => Response | undefined) {
  return vi.fn<typeof fetch>(async (input) => handler(requestUrl(input)) ?? new Response("not found", { status: 404 }));
}

function onlineStatus(overrides: Record<string, unknown> = {}) {
  return {
    online: true,
    players: {
      online: 2,
      max: 20,
      list: [{ name_clean: "Steve" }, { name_clean: "Creeper" }],
    },
    version: { name_clean: "Fabric 1.21.1" },
    ...overrides,
  };
}

async function seedPlayers() {
  await createPlayer(env.DB, { mcName: "Steve", discordId: FRIEND_ID, ipv4: "192.168.1.10", now: SEED_NOW });
  await createPlayer(env.DB, { mcName: "Creeper", discordId: OTHER_ID, ipv4: "192.168.1.42", now: SEED_NOW });
  await createPlayer(env.DB, { mcName: "Zombie", discordId: ZOMBIE_ID, ipv4: "10.0.0.23", now: SEED_NOW });
  await env.DB.prepare("UPDATE players SET discord_username = ?, discord_display_name = ? WHERE mc_name = ?")
    .bind("steve", "Steve", "Steve")
    .run();
}

interface PlayerBody {
  mcName: string;
  online: boolean;
  discordUsername: string | null;
  discordDisplayName: string | null;
  linkedAt: string;
}

interface PlayersBody {
  players: PlayerBody[];
  status: { online: boolean; playersOnline: number; playersMax: number; version: string | null };
}

beforeEach(async () => {
  await resetPlayers(env.DB);
});

describe("GET /api/players", () => {
  const UNLINKED_ID = "500000000000000005";

  async function getPlayers(app: ReturnType<typeof makeApp>, customEnv: Env = env, userId = FRIEND_ID) {
    const cookie = await cookieFor(env, userId);
    return app.request(`${BASE}/api/players`, { headers: { Cookie: cookie } }, customEnv);
  }

  it("rejects signed-out visitors and skips the status lookup", async () => {
    await seedPlayers();
    const fetchMock = upstreamFetch(() => undefined);
    const app = makeApp({ fetch: fetchMock });

    const res = await app.request(`${BASE}/api/players`, {}, env);

    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects signed-in users who are not linked to a player and are not admins", async () => {
    await seedPlayers();
    const fetchMock = upstreamFetch(() => undefined);
    const app = makeApp({ fetch: fetchMock });

    const res = await getPlayers(app, env, UNLINKED_ID);

    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows admins without a linked player to view the roster", async () => {
    await seedPlayers();
    const fetchMock = upstreamFetch((url) => (url === STATUS_URL ? jsonResponse({ online: false }) : undefined));
    const app = makeApp({ fetch: fetchMock });

    const res = await getPlayers(app, env, ADMIN_ID);

    expect(res.status).toBe(200);
    expect(((await res.json()) as PlayersBody).players).toHaveLength(3);
  });

  it("returns usernames with online state for a linked player", async () => {
    await seedPlayers();
    const fetchMock = upstreamFetch((url) => (url === STATUS_URL ? jsonResponse(onlineStatus()) : undefined));
    const app = makeApp({ fetch: fetchMock });

    const res = await getPlayers(app);

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = (await res.json()) as PlayersBody;
    expect(body).toEqual({
      players: [
        {
          mcName: "Creeper",
          online: true,
          discordUsername: null,
          discordDisplayName: null,
          linkedAt: SEED_NOW,
        },
        {
          mcName: "Steve",
          online: true,
          discordUsername: "steve",
          discordDisplayName: "Steve",
          linkedAt: SEED_NOW,
        },
        {
          mcName: "Zombie",
          online: false,
          discordUsername: null,
          discordDisplayName: null,
          linkedAt: SEED_NOW,
        },
      ],
      status: { online: true, playersOnline: 2, playersMax: 20, version: "Fabric 1.21.1" },
    });
    const raw = JSON.stringify(body);
    expect(raw).not.toContain("192.168.");
    expect(raw).not.toContain(FRIEND_ID);
    expect(raw).not.toContain(OTHER_ID);
    expect(raw).not.toContain("discordId");
    expect(raw).not.toContain("ipv4");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestUrl(fetchMock.mock.calls[0]![0])).toBe(STATUS_URL);
  });

  it("matches sample names case-insensitively and strips formatting codes", async () => {
    await seedPlayers();
    const fetchMock = upstreamFetch((url) =>
      url === STATUS_URL
        ? jsonResponse(
            onlineStatus({
              players: { online: 3, max: 20, list: [{ name_clean: "§aSTEVE" }, { name_clean: "Zombie" }] },
            }),
          )
        : undefined,
    );
    const app = makeApp({ fetch: fetchMock });

    const body = (await (await getPlayers(app)).json()) as PlayersBody;

    expect(body.players).toEqual([
      {
        mcName: "Creeper",
        online: false,
        discordUsername: null,
        discordDisplayName: null,
        linkedAt: SEED_NOW,
      },
      {
        mcName: "Steve",
        online: true,
        discordUsername: "steve",
        discordDisplayName: "Steve",
        linkedAt: SEED_NOW,
      },
      {
        mcName: "Zombie",
        online: true,
        discordUsername: null,
        discordDisplayName: null,
        linkedAt: SEED_NOW,
      },
    ]);
  });

  it("reports everyone offline while keeping the player list when the server is offline", async () => {
    await seedPlayers();
    const app = makeApp({
      fetch: upstreamFetch((url) => (url === STATUS_URL ? jsonResponse({ online: false }) : undefined)),
    });

    const res = await getPlayers(app);
    const body = (await res.json()) as PlayersBody;

    expect(res.status).toBe(200);
    expect(body.status).toEqual({ online: false, playersOnline: 0, playersMax: 0, version: null });
    expect(body.players.every((player) => player.online === false)).toBe(true);
  });

  it("degrades to an offline status when the status API fails or returns a bad payload", async () => {
    await seedPlayers();
    const failing = makeApp({
      fetch: vi.fn<typeof fetch>(async () => {
        throw new Error("network down");
      }),
    });
    const failingBody = (await (await getPlayers(failing)).json()) as PlayersBody;
    expect(failingBody.status.online).toBe(false);
    expect(failingBody.players).toHaveLength(3);

    const badPayload = makeApp({
      fetch: upstreamFetch((url) => (url === STATUS_URL ? new Response("not json", { status: 200 }) : undefined)),
    });
    const badBody = (await (await getPlayers(badPayload)).json()) as PlayersBody;
    expect(badBody.status.online).toBe(false);
    expect(badBody.players.every((player) => player.online === false)).toBe(true);

    const serverError = makeApp({
      fetch: upstreamFetch((url) => (url === STATUS_URL ? new Response("boom", { status: 502 }) : undefined)),
    });
    const errorRes = await getPlayers(serverError);
    expect(errorRes.status).toBe(200);
    expect(((await errorRes.json()) as PlayersBody).status.online).toBe(false);
  });

  it("uses a custom server port when configured", async () => {
    await seedPlayers();
    const fetchMock = upstreamFetch((url) => (url.startsWith(STATUS_URL) ? jsonResponse({ online: false }) : undefined));
    const app = makeApp({ fetch: fetchMock });
    const customEnv = { ...env, MC_SERVER_PORT: "25566" } as Env;

    await getPlayers(app, customEnv);

    expect(requestUrl(fetchMock.mock.calls[0]![0])).toBe(`${STATUS_URL}?port=25566`);
  });

  it("does not call the status API when no server address is configured", async () => {
    await seedPlayers();
    const fetchMock = upstreamFetch(() => undefined);
    const app = makeApp({ fetch: fetchMock });
    const noServer = { ...env, MC_SERVER_ADDRESS: "" } as Env;

    const res = await getPlayers(app, noServer);
    const body = (await res.json()) as PlayersBody;

    expect(res.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(body.status.online).toBe(false);
    expect(body.players).toEqual([
      {
        mcName: "Creeper",
        online: false,
        discordUsername: null,
        discordDisplayName: null,
        linkedAt: SEED_NOW,
      },
      {
        mcName: "Steve",
        online: false,
        discordUsername: "steve",
        discordDisplayName: "Steve",
        linkedAt: SEED_NOW,
      },
      {
        mcName: "Zombie",
        online: false,
        discordUsername: null,
        discordDisplayName: null,
        linkedAt: SEED_NOW,
      },
    ]);
  });

  it("returns an empty list when no players are linked", async () => {
    const fetchMock = upstreamFetch((url) => (url === STATUS_URL ? jsonResponse({ online: false }) : undefined));
    const app = makeApp({ fetch: fetchMock });
    const body = (await (await getPlayers(app, env, ADMIN_ID)).json()) as PlayersBody;
    expect(body.players).toEqual([]);
  });
});

describe("GET /api/status.svg", () => {
  it("renders an online pixel badge with player counts and a public cache header", async () => {
    const fetchMock = upstreamFetch((url) => (url === STATUS_URL ? jsonResponse(onlineStatus()) : undefined));
    const app = makeApp({ fetch: fetchMock });

    const res = await app.request(`${BASE}/api/status.svg`, {}, env);

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/svg+xml; charset=utf-8");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    const svg = await res.text();
    expect(svg).toContain("<svg");
    expect(svg).toContain("Medovník");
    expect(svg).toContain("smp");
    expect(svg).toContain("chill");
    expect(svg).toContain("#F3DBA2");
    expect(svg).toContain("#D79C3E");
    expect(svg).toContain("#E5BB6E");
    expect(svg).toContain("#8A8A8A");
    expect(svg).toContain("ONLINE");
    expect(svg).toContain("2 / 20");
    expect(svg).not.toContain("Steve");
    expect(svg).not.toContain("Creeper");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("renders OFFLINE when the server is offline", async () => {
    const app = makeApp({
      fetch: upstreamFetch((url) => (url === STATUS_URL ? jsonResponse({ online: false }) : undefined)),
    });

    const res = await app.request(`${BASE}/api/status.svg`, {}, env);

    expect(res.status).toBe(200);
    const svg = await res.text();
    expect(svg).toContain("OFFLINE");
    expect(svg).not.toContain("ONLINE");
  });

  it("degrades to OFFLINE when the status API fails or returns bad JSON", async () => {
    const throwing = makeApp({
      fetch: vi.fn<typeof fetch>(async () => {
        throw new Error("network down");
      }),
    });
    const failed = await throwing.request(`${BASE}/api/status.svg`, {}, env);
    expect(failed.status).toBe(200);
    expect(await failed.text()).toContain("OFFLINE");

    const badPayload = makeApp({
      fetch: upstreamFetch((url) => (url === STATUS_URL ? new Response("not json", { status: 200 }) : undefined)),
    });
    const malformed = await badPayload.request(`${BASE}/api/status.svg`, {}, env);
    expect(malformed.status).toBe(200);
    expect(await malformed.text()).toContain("OFFLINE");
  });

  it("clamps huge player counts to fit the badge", async () => {
    const app = makeApp({
      fetch: upstreamFetch((url) =>
        url === STATUS_URL
          ? jsonResponse(onlineStatus({ players: { online: 1e21, max: 2147483647, list: [] } }))
          : undefined,
      ),
    });

    const res = await app.request(`${BASE}/api/status.svg`, {}, env);

    expect(res.status).toBe(200);
    const svg = await res.text();
    expect(svg).toContain("ONLINE");
    expect(svg).toContain("9999 / 9999");
    expect(svg).not.toContain("1e+21");
    expect(svg).not.toContain("2147483647");
  });

  it("renders 0 / 0 when player counts are missing from the status payload", async () => {
    const app = makeApp({
      fetch: upstreamFetch((url) =>
        url === STATUS_URL ? jsonResponse(onlineStatus({ players: { list: [] } })) : undefined,
      ),
    });

    const res = await app.request(`${BASE}/api/status.svg`, {}, env);

    expect(res.status).toBe(200);
    const svg = await res.text();
    expect(svg).toContain("ONLINE");
    expect(svg).toContain("0 / 0");
    expect(svg).not.toContain("NaN");
    expect(svg).toContain("</svg>");
  });

  it("renders OFFLINE without fetching when no server address is configured", async () => {
    const fetchMock = upstreamFetch(() => undefined);
    const app = makeApp({ fetch: fetchMock });
    const noServer = { ...env, MC_SERVER_ADDRESS: "" } as Env;

    const res = await app.request(`${BASE}/api/status.svg`, {}, noServer);

    expect(res.status).toBe(200);
    expect(await res.text()).toContain("OFFLINE");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still renders when unrelated auth secrets are not configured", async () => {
    const app = makeApp({
      fetch: upstreamFetch((url) => (url === STATUS_URL ? jsonResponse(onlineStatus()) : undefined)),
    });
    const noAuth = {
      ...env,
      DISCORD_CLIENT_SECRET: "",
      SESSION_SECRET: "",
      PLUGIN_API_KEY: "",
    } as Env;

    const res = await app.request(`${BASE}/api/status.svg`, {}, noAuth);

    expect(res.status).toBe(200);
    const svg = await res.text();
    expect(svg).toContain("ONLINE");
    expect(svg).toContain("2 / 20");
  });
});

describe("GET /api/status", () => {
  interface StatusBody {
    online: boolean;
    playersOnline: number;
    playersMax: number;
    version: string | null;
  }

  it("returns public server status without player names or IPs", async () => {
    const fetchMock = upstreamFetch((url) => (url === STATUS_URL ? jsonResponse(onlineStatus()) : undefined));
    const app = makeApp({ fetch: fetchMock });

    const res = await app.request(`${BASE}/api/status`, {}, env);

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=30");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    const body = (await res.json()) as StatusBody;
    expect(body).toEqual({
      online: true,
      playersOnline: 2,
      playersMax: 20,
      version: "Fabric 1.21.1",
    });
    const raw = JSON.stringify(body);
    expect(raw).not.toContain("Steve");
    expect(raw).not.toContain("Creeper");
    expect(raw).not.toContain("192.168.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns offline zeros when the status API fails, returns bad JSON, or no server is configured", async () => {
    const throwing = makeApp({
      fetch: vi.fn<typeof fetch>(async () => {
        throw new Error("network down");
      }),
    });
    const failed = await throwing.request(`${BASE}/api/status`, {}, env);
    expect(failed.status).toBe(200);
    expect(await failed.json()).toEqual({
      online: false,
      playersOnline: 0,
      playersMax: 0,
      version: null,
    });

    const badPayload = makeApp({
      fetch: upstreamFetch((url) => (url === STATUS_URL ? new Response("not json", { status: 200 }) : undefined)),
    });
    expect((await badPayload.request(`${BASE}/api/status`, {}, env)).status).toBe(200);

    const fetchMock = upstreamFetch(() => undefined);
    const app = makeApp({ fetch: fetchMock });
    const noServer = { ...env, MC_SERVER_ADDRESS: "" } as Env;
    const off = await app.request(`${BASE}/api/status`, {}, noServer);
    expect(await off.json()).toEqual({
      online: false,
      playersOnline: 0,
      playersMax: 0,
      version: null,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still responds when unrelated auth secrets are not configured", async () => {
    const app = makeApp({
      fetch: upstreamFetch((url) => (url === STATUS_URL ? jsonResponse(onlineStatus()) : undefined)),
    });
    const noAuth = { ...env, DISCORD_CLIENT_SECRET: "", SESSION_SECRET: "", PLUGIN_API_KEY: "" } as Env;

    const res = await app.request(`${BASE}/api/status`, {}, noAuth);

    expect(res.status).toBe(200);
    expect(((await res.json()) as StatusBody).online).toBe(true);
  });
});

describe("GET /api/player-render/:mcName", () => {
  const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const RENDER_URL = "https://mc-heads.net/body/Notch/right";

  it("proxies the 3D body render from mc-heads with long cache headers", async () => {
    const fetchMock = upstreamFetch((url) =>
      url === RENDER_URL
        ? new Response(PNG_BYTES, { status: 200, headers: { "Content-Type": "image/png" } })
        : undefined,
    );
    const app = makeApp({ fetch: fetchMock });

    const res = await app.request(`${BASE}/api/player-render/Notch`, {}, env);

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=86400, immutable");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG_BYTES);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestUrl(fetchMock.mock.calls[0]![0])).toBe(RENDER_URL);
  });

  it("returns 404 for invalid usernames or failed renders", async () => {
    const fetchMock = upstreamFetch(() => undefined);
    const app = makeApp({ fetch: fetchMock });
    expect((await app.request(`${BASE}/api/player-render/bad-name`, {}, env)).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();

    const failing = makeApp({
      fetch: upstreamFetch((url) =>
        url.startsWith("https://mc-heads.net/")
          ? new Response("rate limited", { status: 200, headers: { "Content-Type": "text/html" } })
          : undefined,
      ),
    });
    const res = await failing.request(`${BASE}/api/player-render/Notch`, {}, env);
    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300");
  });
});

describe("GET /api/avatar/:mcName", () => {
  const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const AVATAR_URL = "https://mc-heads.net/avatar/Notch/64";

  function avatarFetch(handler: (url: string) => Response | undefined) {
    return upstreamFetch(handler);
  }

  it("proxies the skin head from mc-heads with long cache headers", async () => {
    const fetchMock = avatarFetch((url) =>
      url === AVATAR_URL
        ? new Response(PNG_BYTES, { status: 200, headers: { "Content-Type": "image/png" } })
        : undefined,
    );
    const app = makeApp({ fetch: fetchMock });

    const res = await app.request(`${BASE}/api/avatar/Notch`, {}, env);

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=86400, immutable");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG_BYTES);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestUrl(fetchMock.mock.calls[0]![0])).toBe(AVATAR_URL);
  });

  it("rejects invalid usernames without calling upstream services", async () => {
    const fetchMock = avatarFetch(() => undefined);
    const app = makeApp({ fetch: fetchMock });

    const res = await app.request(`${BASE}/api/avatar/bad-name`, {}, env);

    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 404 when mc-heads fails, returns HTML or an empty body", async () => {
    const fetchMock = avatarFetch((url) =>
      url.startsWith("https://mc-heads.net/") ? new Response("nope", { status: 503 }) : undefined,
    );
    const app = makeApp({ fetch: fetchMock });
    const res = await app.request(`${BASE}/api/avatar/Notch`, {}, env);
    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300");

    const htmlInsteadOfImage = makeApp({
      fetch: avatarFetch((url) =>
        url.startsWith("https://mc-heads.net/")
          ? new Response("<html>rate limited</html>", { status: 200, headers: { "Content-Type": "text/html" } })
          : undefined,
      ),
    });
    expect((await htmlInsteadOfImage.request(`${BASE}/api/avatar/Notch`, {}, env)).status).toBe(404);

    const emptyBody = makeApp({
      fetch: avatarFetch((url) =>
        url.startsWith("https://mc-heads.net/")
          ? new Response(new Uint8Array(), { status: 200, headers: { "Content-Type": "image/png" } })
          : undefined,
      ),
    });
    expect((await emptyBody.request(`${BASE}/api/avatar/Notch`, {}, env)).status).toBe(404);

    const throwing = makeApp({
      fetch: vi.fn<typeof fetch>(async () => {
        throw new Error("offline");
      }),
    });
    expect((await throwing.request(`${BASE}/api/avatar/Notch`, {}, env)).status).toBe(404);
  });
});
