import { Hono } from "hono";
import { resolveDeps, type AppDeps } from "./deps";
import { ConfigError, publicConfigFromEnv, type Env } from "./env";
import { registerAccountRoutes } from "./routes/account";
import { registerAdminRoutes } from "./routes/admin";
import { registerAuthRoutes } from "./routes/auth";
import { registerCheckRoutes } from "./routes/check";
import { registerPublicRoutes } from "./routes/public";

const CONFIG_ERROR_MESSAGE = "The server isn't configured correctly. Please contact the admin.";
const SERVER_ERROR_MESSAGE = "Something went wrong. Please try again.";
const NOT_FOUND_MESSAGE = "This address doesn't exist.";
const HTML_SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' data: https://cdn.discordapp.com https://cdn.modrinth.com; style-src 'self'; script-src 'self'; connect-src 'self' https://api4.ipify.org; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "geolocation=(), microphone=(), camera=()",
};

function isJsonRoute(pathname: string): boolean {
  return (
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    pathname === "/auth" ||
    pathname.startsWith("/auth/")
  );
}

export function createApp(deps: Partial<AppDeps> = {}): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>();
  // Resolve defaults now so all route modules share one clock/fetch implementation.
  const d = resolveDeps(deps);

  app.use("/api/*", async (c, next) => {
    await next();
    // Player head images and the public server status endpoints set their own cache headers.
    if (
      c.req.path.startsWith("/api/avatar/") ||
      c.req.path.startsWith("/api/player-render/") ||
      c.req.path === "/api/status" ||
      c.req.path === "/api/status.svg"
    )
      return;
    c.header("Cache-Control", "no-store");
  });

  app.get("/api/config", (c) => c.json(publicConfigFromEnv(c.env)));

  // QR/chat link target: start Discord login, then land on /app where the IP is synced automatically.
  app.get("/verify", (c) => {
    c.header("Cache-Control", "no-store");
    return c.redirect("/auth/login?next=/app", 302);
  });

  registerAuthRoutes(app, d);
  registerAccountRoutes(app, d);
  registerAdminRoutes(app, d);
  registerCheckRoutes(app);
  registerPublicRoutes(app, d);

  app.notFound(async (c) => {
    if (isJsonRoute(new URL(c.req.url).pathname)) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "not_found", message: NOT_FOUND_MESSAGE }, 404);
    }
    try {
      const page = await c.env.ASSETS.fetch(new URL("/404.html", c.req.url));
      if (page.ok) {
        const html = await page.text();
        const headers = new Headers(page.headers);
        // The body is recreated from decoded text, so asset framing headers no longer apply.
        headers.delete("Content-Encoding");
        headers.delete("Content-Length");
        for (const [name, value] of Object.entries(HTML_SECURITY_HEADERS)) {
          headers.set(name, value);
        }
        headers.set("Content-Type", "text/html; charset=utf-8");
        return new Response(html, { status: 404, headers });
      }
    } catch {
      // Fall through to the minimal plain-text response.
    }
    return c.text("Not Found", 404);
  });

  app.onError((err, c) => {
    c.header("Cache-Control", "no-store");
    if (err instanceof ConfigError) {
      console.error("configuration error:", err.message);
      return c.json({ error: "server_error", message: CONFIG_ERROR_MESSAGE }, 500);
    }
    console.error("request error:", err.message);
    return c.json({ error: "server_error", message: SERVER_ERROR_MESSAGE }, 500);
  });

  return app;
}
