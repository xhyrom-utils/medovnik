import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createPlayer, updatePlayerIpState } from "../src/db";
import { BASE, makeApp, resetPlayers } from "./helpers";

const PLUGIN_KEY = "test-plugin-api-key-0123456789";
const SEED_NOW = "2026-01-01T00:00:00.000Z";
const INVALID_REQUEST_MESSAGE = "Požiadavka nemá správny tvar.";
const UNAUTHORIZED_MESSAGE = "Prihlás sa Discordom.";

const SAMO_ID = "284917305612345678";
const IPV6_ID = "384917305612345678";
const NO_IP_ID = "484917305612345678";

interface CheckBody {
  allow: boolean;
  reason?: string;
  mcName?: string;
}

interface ErrorBody {
  error: string;
  message: string;
}

function checkRequest(
  app: ReturnType<typeof makeApp>,
  body: unknown,
  options: {
    authorization?: string | null;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...options.headers,
  };
  if (options.authorization !== undefined && options.authorization !== null) {
    headers.Authorization = options.authorization;
  }
  return app.request(
    `${BASE}/api/check`,
    {
      method: "POST",
      headers,
      body: typeof body === "string" ? body : JSON.stringify(body),
    },
    env,
  );
}

async function seedPlayers(): Promise<void> {
  await createPlayer(env.DB, {
    mcName: "Samo_Nozky",
    discordId: SAMO_ID,
    ipv4: "85.248.12.34",
    now: SEED_NOW,
  });
  await createPlayer(env.DB, {
    mcName: "IPv6Only",
    discordId: IPV6_ID,
    ipv4: null,
    now: SEED_NOW,
  });
  await updatePlayerIpState(
    env.DB,
    "IPv6Only",
    { ipv4: null, ipv6: "2001:db8:1:2::10", ipUpdatedAt: SEED_NOW },
    SEED_NOW,
  );
  await createPlayer(env.DB, {
    mcName: "NoIp",
    discordId: NO_IP_ID,
    ipv4: null,
    now: SEED_NOW,
  });
}

beforeEach(async () => {
  await resetPlayers(env.DB);
  await seedPlayers();
});

describe("POST /api/check authorization", () => {
  it("rejects a request without an Authorization header", async () => {
    const app = makeApp();
    const res = await checkRequest(app, { mcName: "Samo_Nozky", ip: "85.248.12.34" });

    expect(res.status).toBe(401);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(((await res.json()) as ErrorBody).error).toBe("unauthorized");
  });

  it("rejects a wrong Bearer token", async () => {
    const app = makeApp();
    const res = await checkRequest(
      app,
      { mcName: "Samo_Nozky", ip: "85.248.12.34" },
      { authorization: "Bearer wrong" },
    );

    expect(res.status).toBe(401);
    expect(((await res.json()) as ErrorBody).error).toBe("unauthorized");
  });

  it("requires the exact case-sensitive Bearer prefix", async () => {
    const app = makeApp();
    const lower = await checkRequest(
      app,
      { mcName: "Samo_Nozky", ip: "85.248.12.34" },
      { authorization: `bearer ${PLUGIN_KEY}` },
    );
    expect(lower.status).toBe(401);

    const noSpace = await checkRequest(
      app,
      { mcName: "Samo_Nozky", ip: "85.248.12.34" },
      { authorization: `Bearer${PLUGIN_KEY}` },
    );
    expect(noSpace.status).toBe(401);
  });
});

describe("POST /api/check decisions", () => {
  it("allows an exact IPv4 match with the canonical stored nick", async () => {
    const app = makeApp();
    const res = await checkRequest(
      app,
      { mcName: "Samo_Nozky", ip: "85.248.12.34" },
      { authorization: `Bearer ${PLUGIN_KEY}` },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ allow: true, mcName: "Samo_Nozky" });
  });

  it("matches case-insensitive nick and IPv4-mapped IPv6 addresses", async () => {
    const app = makeApp();
    const res = await checkRequest(
      app,
      { mcName: "samo_nozky", ip: "::ffff:85.248.12.34" },
      { authorization: `Bearer ${PLUGIN_KEY}` },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ allow: true, mcName: "Samo_Nozky" });
  });

  it("returns ip_mismatch for a different IPv4", async () => {
    const app = makeApp();
    const res = await checkRequest(
      app,
      { mcName: "Samo_Nozky", ip: "85.248.12.35" },
      { authorization: `Bearer ${PLUGIN_KEY}` },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      allow: false,
      reason: "ip_mismatch",
      mcName: "Samo_Nozky",
    });
  });

  it("returns not_linked for an unknown nick", async () => {
    const app = makeApp();
    const res = await checkRequest(
      app,
      { mcName: "Neznamy", ip: "85.248.12.34" },
      { authorization: `Bearer ${PLUGIN_KEY}` },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ allow: false, reason: "not_linked" });
  });

  it("returns no_ip for a player without any stored IP", async () => {
    const app = makeApp();
    const res = await checkRequest(
      app,
      { mcName: "NoIp", ip: "85.248.12.34" },
      { authorization: `Bearer ${PLUGIN_KEY}` },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      allow: false,
      reason: "no_ip",
      mcName: "NoIp",
    });
  });

  it("allows an IPv6 address within the same /64 prefix", async () => {
    const app = makeApp();
    const res = await checkRequest(
      app,
      { mcName: "IPv6Only", ip: "2001:db8:1:2:ffff::5" },
      { authorization: `Bearer ${PLUGIN_KEY}` },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ allow: true, mcName: "IPv6Only" });
  });

  it("returns ip_mismatch for an IPv6 address in another /64 prefix", async () => {
    const app = makeApp();
    const res = await checkRequest(
      app,
      { mcName: "IPv6Only", ip: "2001:db8:1:3::10" },
      { authorization: `Bearer ${PLUGIN_KEY}` },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      allow: false,
      reason: "ip_mismatch",
      mcName: "IPv6Only",
    });
  });
});

describe("POST /api/check validation and isolation", () => {
  it("rejects malformed JSON with invalid_request", async () => {
    const app = makeApp();
    const res = await checkRequest(app, "{not json", {
      authorization: `Bearer ${PLUGIN_KEY}`,
    });

    expect(res.status).toBe(400);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({
      error: "invalid_request",
      message: INVALID_REQUEST_MESSAGE,
    });
  });

  it("rejects an invalid mcName with invalid_request", async () => {
    const app = makeApp();
    const res = await checkRequest(
      app,
      { mcName: "bad-name", ip: "1.2.3.4" },
      { authorization: `Bearer ${PLUGIN_KEY}` },
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "invalid_request",
      message: INVALID_REQUEST_MESSAGE,
    });
  });

  it("rejects an invalid IP with invalid_request", async () => {
    const app = makeApp();
    const res = await checkRequest(
      app,
      { mcName: "Samo_Nozky", ip: "999.1.1.1" },
      { authorization: `Bearer ${PLUGIN_KEY}` },
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "invalid_request",
      message: INVALID_REQUEST_MESSAGE,
    });
  });

  it("ignores session cookies and foreign Origin headers when the Bearer key is valid", async () => {
    const app = makeApp();
    const res = await checkRequest(
      app,
      { mcName: "Samo_Nozky", ip: "85.248.12.34" },
      {
        authorization: `Bearer ${PLUGIN_KEY}`,
        headers: {
          Cookie: "medovnik_session=garbage",
          Origin: "https://evil.example",
        },
      },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ allow: true, mcName: "Samo_Nozky" });
  });
});
