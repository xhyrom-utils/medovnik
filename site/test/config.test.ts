import { env } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import {
  ConfigError,
  publicConfig,
  publicConfigFromEnv,
  readConfig,
  type Env,
} from "../src/env";
import { BASE, makeApp } from "./helpers";

describe("GET /api/config", () => {
  it("returns the public configuration with no-store caching", async () => {
    const app = makeApp();
    const res = await app.request(`${BASE}/api/config`, {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({
      serverAddress: "mc.example.test",
      serverPort: null,
      ipv4LookupUrl: "https://api4.ipify.org?format=json",
    });
  });
});

describe("unknown API/auth routes", () => {
  it("returns JSON not_found with no-store caching", async () => {
    const app = makeApp();
    for (const path of ["/api/missing", "/auth/missing"]) {
      const res = await app.request(`${BASE}${path}`, {}, env);
      expect(res.status).toBe(404);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(await res.json()).toEqual({ error: "not_found", message: expect.any(String) });
    }
  });
});

describe("unknown site routes", () => {
  it("serves the HTML 404 page with status 404", async () => {
    const app = makeApp();
    const html = "<!doctype html><html lang=\"en\"><body>Page not found</body></html>";
    const fetchAsset = vi.fn(async (input: RequestInfo | URL) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/404.html")) {
        return new Response(html, { status: 200, headers: { "Content-Type": "text/html" } });
      }
      return new Response("missing", { status: 404 });
    });
    const res = await app.request(
      `${BASE}/neexistujuca-stranka`,
      {},
      { ...env, ASSETS: { fetch: fetchAsset } as unknown as Fetcher },
    );
    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("Permissions-Policy")).toBe("geolocation=(), microphone=(), camera=()");
    expect(await res.text()).toBe(html);
    expect(fetchAsset).toHaveBeenCalledTimes(1);
  });

  it("falls back to plain text when the 404 asset cannot be fetched", async () => {
    const app = makeApp();
    const fetchAsset = vi.fn(async () => {
      throw new Error("asset unavailable");
    });
    const res = await app.request(
      `${BASE}/neexistujuca-stranka`,
      {},
      { ...env, ASSETS: { fetch: fetchAsset } as unknown as Fetcher },
    );
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("Not Found");
  });
});

describe("readConfig", () => {
  it("throws ConfigError when SESSION_SECRET is shorter than 32 characters", () => {
    expect(() => readConfig({ ...env, SESSION_SECRET: "short" })).toThrow(ConfigError);
    expect(() => readConfig({ ...env, SESSION_SECRET: "short" })).toThrow(/SESSION_SECRET/);
  });

  it("rejects example placeholder SESSION_SECRET without echoing it", () => {
    const placeholder = "replace-with-at-least-32-character-random-string";
    let caught: unknown;
    try {
      readConfig({ ...env, SESSION_SECRET: placeholder });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ConfigError);
    const message = (caught as Error).message;
    expect(message).toMatch(/SESSION_SECRET/);
    expect(message).toMatch(/vygeneruj|generate/i);
    expect(message).not.toContain(placeholder);
  });

  it("rejects example and mod placeholder PLUGIN_API_KEY without echoing it", () => {
    for (const placeholder of [
      "replace-with-at-least-16-character-key",
      "REPLACE_WITH_PLUGIN_API_KEY",
      "Replace-With-At-Least-16-Character-Key",
    ]) {
      let caught: unknown;
      try {
        readConfig({ ...env, PLUGIN_API_KEY: placeholder });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ConfigError);
      const message = (caught as Error).message;
      expect(message).toMatch(/PLUGIN_API_KEY/);
      expect(message).toMatch(/vygeneruj|generate/i);
      expect(message).not.toContain(placeholder);
    }
  });

  it("hides default server port 25565 and exposes custom ports", () => {
    expect(publicConfig(readConfig({ ...env, MC_SERVER_PORT: "25565" })).serverPort).toBeNull();
    expect(publicConfig(readConfig({ ...env, MC_SERVER_PORT: "25566" })).serverPort).toBe(25566);
  });

  it("rejects invalid ports", () => {
    expect(() => readConfig({ ...env, MC_SERVER_PORT: "0" })).toThrow(ConfigError);
    expect(() => readConfig({ ...env, MC_SERVER_PORT: "70000" })).toThrow(ConfigError);
    expect(() => readConfig({ ...env, MC_SERVER_PORT: "abc" })).toThrow(ConfigError);
  });
});

describe("GET /verify", () => {
  it("starts Discord login and returns to /app for automatic IP sync", async () => {
    const app = makeApp();
    const res = await app.request(`${BASE}/verify`, {}, env);
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/auth/login?next=/app");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("publicConfigFromEnv", () => {
  it("works without secrets and never throws", () => {
    const { DISCORD_CLIENT_SECRET, SESSION_SECRET, PLUGIN_API_KEY, ...publicEnv } = env;
    void DISCORD_CLIENT_SECRET;
    void SESSION_SECRET;
    void PLUGIN_API_KEY;
    const envWithoutSecrets = publicEnv as unknown as Env;
    expect(publicConfigFromEnv(envWithoutSecrets)).toEqual({
      serverAddress: "mc.example.test",
      serverPort: null,
      ipv4LookupUrl: "https://api4.ipify.org?format=json",
    });
    expect(
      publicConfigFromEnv({ ...envWithoutSecrets, MC_SERVER_PORT: "not-a-port" }).serverPort,
    ).toBeNull();
  });
});
