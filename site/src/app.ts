import { Hono } from "hono";
import { resolveDeps, type AppDeps } from "./deps";
import { ConfigError, publicConfigFromEnv, type Env } from "./env";
import { registerAccountRoutes } from "./routes/account";
import { registerAdminRoutes } from "./routes/admin";
import { registerAuthRoutes } from "./routes/auth";
import { registerCheckRoutes } from "./routes/check";

const CONFIG_ERROR_MESSAGE = "Server nie je správne nakonfigurovaný. Ozvi sa adminovi.";
const SERVER_ERROR_MESSAGE = "Niečo sa pokazilo. Skús to znova.";
const NOT_FOUND_MESSAGE = "Táto adresa neexistuje.";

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
    c.header("Cache-Control", "no-store");
  });

  app.get("/api/config", (c) => c.json(publicConfigFromEnv(c.env)));

  registerAuthRoutes(app, d);
  registerAccountRoutes(app, d);
  registerAdminRoutes(app, d);
  registerCheckRoutes(app);

  app.notFound(async (c) => {
    if (isJsonRoute(new URL(c.req.url).pathname)) {
      c.header("Cache-Control", "no-store");
      return c.json({ error: "not_found", message: NOT_FOUND_MESSAGE }, 404);
    }
    try {
      const page = await c.env.ASSETS.fetch(new URL("/404.html", c.req.url));
      if (page.ok) {
        const html = await page.text();
        return new Response(html, {
          status: 404,
          headers: { "Content-Type": "text/html; charset=utf-8" },
        });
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
