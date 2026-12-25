# Medovník

Private Minecraft server access for a group of friends: Discord login on a small Cloudflare-hosted website, a Fabric server-side mod that checks the player's IP at login, and an admin page for pre-linking Discord accounts to Minecraft usernames. When a friend's IP changes, they open the site, log in with Discord and their IP is updated without the admin touching anything.

> UI copy, API messages and mod kick messages are English. The product name "Medovník" keeps its Slovak diacritic; the mod's registered name is **Medovnik Auth**.

## How it works (pull model)

Cloudflare Workers cannot accept inbound connections or host the Minecraft protocol at the edge, and the game server does not expose an RCON/panel API we could call from the Worker. Instead, the **Fabric server mod pulls the decision** from the Worker during login:

```
 ┌────────────────────┐   OAuth2 (browser, scope identify)   ┌─────────────────────────┐
 │ Friend / Admin     │ ────────────────────────────────────► │ Discord                 │
 │ web browser        │ ◄──────────────────────────────────── │ (authorize / users/@me) │
 └─────────┬──────────┘                                       └─────────────────────────┘
           │ HTTPS, session cookie (medovnik_session)
           ▼
 ┌──────────────────────────────────────────────────────────────────────────────┐
 │ Cloudflare Worker "medovnik"                                                 │
 │ • static pages: /, /app, /admin, 404                                         │
 │ • /auth/login, /auth/callback, /auth/logout                                  │
 │ • /api/me, /api/ip, /api/config                                              │
 │ • /api/admin/players (admin Discord session)                                 │
 │ • /api/check (Authorization: Bearer <PLUGIN_API_KEY>)                        │
 │ • D1 database: players table                                                 │
 └───────────────────────────────▲──────────────────────────────────────────────┘
                                 │ HTTPS POST /api/check  {"mcName","ip"}
                                 │ Authorization: Bearer <PLUGIN_API_KEY>
 ┌───────────────────────────────┴──────────────────────────────────────────────┐
 │ Fabric 1.21.1 server "Medovník"                                              │
 │ • vanilla whitelist stays enabled                                            │
 │ • mod Medovnik Auth (medovnik_auth): mixin before login success → allow / deny            │
 │   deny = disconnect with an English message containing the site URL           │
 └──────────────────────────────────────────────────────────────────────────────┘
```

1. **Admin pre-links accounts** on `/admin`: Minecraft username ↔ Discord ID (optional manual IPv4).
2. **Friend logs in** on `/` with Discord (`scope identify`). `/app` shows their Discord ID to send to the admin until linked; once linked, opening `/app` automatically syncs their current IP (browser IPv4 lookup via `IPV4_LOOKUP_URL` + Worker-observed IPv4/IPv6).
3. **Friend joins the Minecraft server.** The Fabric mod calls `POST /api/check` with the nick and the connecting IP. The Worker matches IPv4 exactly, or IPv6 within the same `/64` prefix, and returns `allow` or a reason (`not_linked`, `no_ip`, `ip_mismatch`). On deny, the mod disconnects the player before login success and shows a short branded verification message with a QR code and a `/verify` link. Opening the link starts Discord login, returns to `/app`, syncs the IP automatically and confirms “Your IP is updated. You can join the server now.”
4. **IP changes** require no admin action: the friend opens `/app` (or scans/opens the kick message's `/verify` link, or clicks **Update IP**) and the next login check uses the new IP.

The IP check runs on the server and vanilla clients need no extra installation. Installing the same `Medovnik Auth` jar on a client is optional and only upgrades the kick screen with a fitted branded layout and QR card.

## Repository layout

```
.github/                    CI for site + mod, Dependabot updates
site/                       Cloudflare Worker + static site (npm workspace) + tests
  src/                      Hono app (TypeScript): env/config, session, IP normalization, db, auth, routes
    routes/                 auth.ts, account.ts, admin.ts, check.ts
  public/                   static assets (no build step): index.html, app.html, admin.html, 404.html
    assets/                 CSS, vanilla ES modules (common.js, home.js, app.js, admin.js), fonts, generated SVG art
    _headers                CSP + security headers
    robots.txt
  scripts/generate-art.mjs  regenerates the 8 pixel-art SVGs in public/assets/art
  scripts/dev-session.mjs   local helper: prints a signed medovnik_session cookie for curl/browser tests
  migrations/0001_init.sql  D1 schema (players table)
  test/                     Vitest tests (worker/D1 integration + unit)
  wrangler.jsonc            Worker name, assets, D1 binding DB, compatibility date
  .dev.vars.example         local config template (copy to .dev.vars, never commit .dev.vars)
  package.json              npm scripts
mod/                        Fabric 1.21.1 server mod (Gradle Kotlin DSL + Yarn mappings + mixin)
  src/main/java/dev/xhyrom/medovnik/auth/
    MedovnikAuth.java        ModInitializer, static check(), logging
    Config.java             config/medovnik-auth.json load/create/normalize
    CheckService.java       java.net.http client for POST /api/check, failOpen policy
    Messages.java           short English verify / unavailable / missing-config messages
    CheckDecision.java      decision record (allow, reason, message)
    KickText.java           branded kick text (honey-gradient title, highlighted URL) and Unicode QR rows
    ClientKickScreen.java   optional client-side branded kick screen with fitted honey-framed QR card
    mixin/ServerLoginNetworkHandlerMixin.java  injects at ServerLoginNetworkHandler.sendSuccessPacket
    mixin/DisconnectedScreenMixin.java, ScreenQrMixin.java, DisconnectedScreenAccessor.java  optional client screen
  src/main/resources/       fabric.mod.json, medovnik-auth.mixins.json
  src/test/                 JUnit 5 tests (Messages, Config, CheckService, KickText)
  licenses/                 ZXING-APACHE-2.0.txt (bundled QR generator)
  build.gradle.kts, gradle.properties, settings.gradle.kts, gradlew
package.json, package-lock.json  root npm workspace + orchestration scripts
Makefile                    short aliases (make test, make build, make dev, make art, ...)
.editorconfig, .gitattributes, .nvmrc  editor, Git and Node conventions
LICENSE                     MIT
README.md
```

This is a polyglot monorepo: `site/` is an npm workspace (Cloudflare Worker + TypeScript + Vitest) and `mod/` is a Gradle Kotlin DSL project (Fabric 1.21.1 + Java 21 + JUnit). Root scripts and the Makefile run the same checks across both without changing directories.

## Local setup

Requirements: **Node.js 24.x** and npm (developed and tested on Node 24.22.1); **JDK 21** only if you also build the mod. No frontend build tool is needed.

From the repository root:

```bash
npm install
cp site/.dev.vars.example site/.dev.vars
# edit site/.dev.vars: Discord client ID/secret, admin Discord ID(s), generated secrets
npm run db:migrate:local
npm run dev
```

Open <http://localhost:8787>. `npm run dev` runs the `dev` script of the `site` workspace (`wrangler dev` on port 8787) with the local D1 database in `site/.wrangler/state` (gitignored). For a clean install use `npm ci`; `make install`, `make dev`, `make test`, `make build` are available as short aliases. The site commands also still work when run directly inside `site/`.

### `.dev.vars`

Copy `site/.dev.vars.example` to `site/.dev.vars` (gitignored). For local development:

| Variable | Secret? | Local value / notes |
|---|---|---|
| `PUBLIC_URL` | no | `http://localhost:8787` (no trailing slash; matches OAuth redirect and controls cookie `Secure` flag — stays off for `http://`) |
| `DISCORD_CLIENT_ID` | no | Discord application Client ID (Developer Portal → OAuth2) |
| `DISCORD_CLIENT_SECRET` | **yes** | Discord Client Secret |
| `SESSION_SECRET` | **yes** | at least 32 characters; generate with `openssl rand -hex 32` (64 chars) |
| `PLUGIN_API_KEY` | **yes** | at least 16 characters; must equal `apiKey` in the mod config; e.g. `openssl rand -hex 24` |
| `ADMIN_DISCORD_IDS` | no | comma-separated Discord user IDs allowed on `/admin` (17–20 digits, not usernames) |
| `MC_SERVER_ADDRESS` | no | address shown on `/app`, e.g. `mc.medovnik.xhyrom.dev`; leave empty to hide the address block |
| `MC_SERVER_PORT` | no | optional; empty or `25565` means default port and is hidden in the UI; any other 1–65535 value is shown as `address:port` |
| `IPV4_LOOKUP_URL` | no | default `https://api4.ipify.org?format=json`; browser-side IPv4 lookup |

Never commit `.dev.vars`. `.dev.vars.example` contains placeholders only.

### Local dev session cookie (no real Discord needed)

Discord OAuth needs real credentials, so for local UI/API testing `scripts/dev-session.mjs` signs the same `v1.<base64url(payload)>.<base64url(HMAC-SHA256)>` session token as `src/session.ts`. It reads `SESSION_SECRET` from the environment first, otherwise from `site/.dev.vars` (resolved relative to the script), and prints `medovnik_session=<token>`:

```bash
cd site
COOKIE=$(node scripts/dev-session.mjs --uid 100000000000000001 --username admin --name "Admin")
curl -sS -H "Cookie: $COOKIE" http://localhost:8787/api/me
```

Options: `--uid <discord-id>` (required, 17–20 digits), `--username <name>` (default `dev`), `--name <display>` (default `Dev`), `--avatar <hash>` (optional), `--days <days>` (default `7`). It fails with a clear stderr message and non-zero exit if `--uid` is invalid or `SESSION_SECRET` is missing/too short. For a browser, put the printed `medovnik_session` value into a cookie for `localhost` (or use Playwright `context.addCookies`). This is a development helper, not a production route.

Example API smoke test against local dev:

```bash
# after logging in / or creating rows as admin; local wrangler dev sees CF-Connecting-IP ::1 (IPv6)
curl -sS -X POST http://localhost:8787/api/check \
  -H "Authorization: Bearer <PLUGIN_API_KEY from .dev.vars>" \
  -H "Content-Type: application/json" \
  -d '{"mcName":"steve","ip":"85.248.12.34"}'
```

Note: `POST /api/ip` requires `Content-Type: application/json` and, in the browser, `{}` is sent; the Worker prefers observed IPv4 from `CF-Connecting-IP` if present, otherwise stores the browser-supplied IPv4 and observed IPv6. Locally `wrangler dev` sets `CF-Connecting-IP` to `::1`, so without a successful IPv4 lookup you will see `{"ipv4":null,"ipv6":"::1","warning":"ipv4_unknown"}` — that is expected and exercises the IPv6-only path.

## Discord Developer Portal setup

1. Create an application at <https://discord.com/developers/applications> (no bot is required).
2. Open **OAuth2**:
   - Add redirect URIs (must match `PUBLIC_URL + /auth/callback` exactly):
     - `http://localhost:8787/auth/callback`
     - `https://medovnik.xhyrom.dev/auth/callback` (production)
   - Copy the **Client ID** and **Client Secret**. The app requests only the `identify` scope; no bot permissions or guild install are needed.
3. Find your Discord user ID: Discord → **Settings → Advanced → Developer Mode**, then right-click your avatar → **Copy User ID**. Put it in `ADMIN_DISCORD_IDS` (comma-separated if multiple admins). IDs are numeric snowflakes, not `@usernames`.
4. Local secrets go into `site/.dev.vars`. For production use Wrangler secrets (below); never put secrets in `wrangler.jsonc` or commit them.

## Deploying to Cloudflare

From `site/`:

```bash
cd site
npx wrangler login
npx wrangler d1 create medovnik-db
```

Copy the printed `database_id` into `site/wrangler.jsonc` → `d1_databases[0].database_id` (replace the all-zero placeholder). Then add the non-secret production vars to `wrangler.jsonc`, for example:

```jsonc
"vars": {
  "PUBLIC_URL": "https://medovnik.xhyrom.dev",
  "DISCORD_CLIENT_ID": "123456789012345678",
  "ADMIN_DISCORD_IDS": "100000000000000001",
  "MC_SERVER_ADDRESS": "mc.medovnik.xhyrom.dev",
  "MC_SERVER_PORT": "",
  "IPV4_LOOKUP_URL": "https://api4.ipify.org?format=json"
}
```

`PUBLIC_URL` must be the public origin **without a trailing slash** and must match the Discord redirect URI (`https://medovnik.xhyrom.dev/auth/callback`). `PUBLIC_URL` starting with `https://` also makes the session cookie `Secure`.

Apply the schema and set the three secret values:

```bash
npm run db:migrate:remote          # wrangler d1 migrations apply medovnik-db --remote
npx wrangler secret put DISCORD_CLIENT_SECRET
npx wrangler secret put SESSION_SECRET
npx wrangler secret put PLUGIN_API_KEY
```

Then verify the bundle and deploy:

```bash
npm run build                      # wrangler deploy --dry-run --outdir dist (does not publish)
npm run deploy                     # wrangler deploy
```

If you change `IPV4_LOOKUP_URL` to a different origin, also update the CSP `connect-src` in `site/public/_headers` (`connect-src 'self' https://api4.ipify.org` by default), otherwise the browser blocks the IPv4 lookup. Redeploy after changing `_headers`. The custom domain should be attached to the Worker so `PUBLIC_URL` matches it.

`site/wrangler.jsonc` sets `assets.run_worker_first` for `/verify`, `/auth/*`, and `/api/*` so browser navigations (Discord OAuth login/callback and QR verification links) reach the Worker instead of the static 404 page. Keep those entries when deploying; without them `/auth/login` works only for non-navigation requests.

## Admin workflow (`/admin`)

1. Log in on `/admin` with a Discord account listed in `ADMIN_DISCORD_IDS` (other logged-in users see “This page is for the admin only.”).
2. In **Add player**, enter:
   - **Minecraft Username** (3–16 chars: letters, digits, underscore; matched case-insensitively),
   - **Discord ID** (17–20 digits),
   - optionally **IPv4** (useful as an immediate fallback before the friend's first login).
3. Where to get a friend's Discord ID:
   - the friend can log in on `/app` while unlinked; their **Your Discord ID** is shown with the button **Copy my Discord ID**,
   - or in Discord: **Settings → Advanced → Developer Mode** on, right-click the user → **Copy User ID**.
4. In **Player list** you can:
   - **Edit IP** inline — enter an IPv4 or leave empty to clear it; **Save** / **Cancel** (invalid input keeps the row in edit mode and shows an English error),
   - **Remove** — two-step confirmation (**Remove this player?** → **Remove** / **Cancel**).
5. Changes take effect immediately; the mod checks the Worker on every login, so no server restart is needed.

## Player flow (`/app`)

- Log in with Discord via **Sign in with Discord**.
- If the admin has not linked the account yet, `/app` shows the Discord ID to copy and send to the admin, plus **Check again** (no logout needed after the admin adds the pair).
- Once linked, `/app` shows the Minecraft username, stored IP, last update time and server address. Opening the page automatically syncs the current IP; **Update IP** does the same manually and shows **IP updated** + the **Done!** stamp. **Copy address** copies the server address.
- Only the player and the admin can see that player's IP.

## Fabric mod (`Medovnik Auth` / `medovnik-auth`)

Built for **Minecraft 1.21.1**, **Fabric Loader ≥ 0.16.0** (developed with 0.20.1), **Java 21**, **no Fabric API dependency**. The IP check runs on the server; the same jar can optionally be installed on clients for the branded kick screen and QR card (`environment: "*"`). It uses classic `fabric-loom` 1.11-SNAPSHOT, Gradle 8.14.4 wrapper and Yarn mappings `1.21.1+build.3`. ZXing core 3.5.3 is bundled for local QR generation (Apache-2.0, `mod/licenses/ZXING-APACHE-2.0.txt`).

### Build

```bash
cd mod
./gradlew test build --console=plain
```

The server jar is `mod/build/libs/medovnik-auth-1.0.0.jar` (do not copy the `-sources.jar`). The first Gradle run downloads Minecraft/Yarn/Loom; it needs internet and Java 21.

### Install and configure

1. Stop the server. Copy `mod/build/libs/medovnik-auth-1.0.0.jar` into the server's `mods/` directory.
2. Start the server once to create `config/medovnik-auth.json`, or create it manually:

```json
{
  "enabled": true,
  "apiUrl": "https://medovnik.xhyrom.dev/api/check",
  "apiKey": "REPLACE_WITH_PLUGIN_API_KEY",
  "siteUrl": "https://medovnik.xhyrom.dev",
  "timeoutMs": 3000,
  "failOpen": false,
  "qrMode": "text"
}
```

| Field | Meaning |
|---|---|
| `enabled` | When `false`, the mod does nothing except log that it is disabled (everyone passes). Keep `true` in production. |
| `apiUrl` | Full URL of the Worker endpoint: `https://medovnik.xhyrom.dev/api/check`. |
| `apiKey` | Must equal the Worker secret `PLUGIN_API_KEY`. The placeholder value makes the config unusable. The key is never logged. |
| `siteUrl` | Public site URL shown in deny/QR messages. Defaults to `https://medovnik.xhyrom.dev` (trailing slash is stripped). |
| `timeoutMs` | HTTP connect/request timeout in milliseconds, default `3000`; valid range is `100`–`30000` (out-of-range values are clamped; `<= 0` falls back to 3000). |
| `failOpen` | Default `false` = **fail-closed**: if verification is impossible, deny the login. Set `true` only if you accept letting players in during API outages. |
| `qrMode` | `text` (default): appends a Unicode full-block QR picture to the kick message so **server-only/vanilla clients** get a scannable QR, while a client with the same jar replaces the screen with a fitted branded layout and QR card. `client`: no block rows for vanilla (styled text only). `off`: no QR. Unknown values fall back to `text`. |

3. Restart the server.

How the check works (actual implementation):

- `fabric.mod.json` declares `environment: "*"` and entrypoint `main` → `dev.xhyrom.medovnik.auth.MedovnikAuth` (a `ModInitializer`; on dedicated servers it loads the config and check service, on clients it only enables the optional QR helpers), loading `medovnik-auth.mixins.json`.
- `ServerLoginNetworkHandlerMixin` injects at `HEAD` of `ServerLoginNetworkHandler.sendSuccessPacket(GameProfile)` (Yarn 1.21.1), calls `POST /api/check` with `{mcName, ip}` from the connection address, and on deny calls `disconnect(MedovnikAuth.kickText(decision))` and cancels the login-success packet.
- Logs every decision without the API key: `ALLOW <nick> from <ip>` or `DENY <nick> from <ip>: <reason>`.
- On deny the player sees a short, clean, branded screen — no technical “IP doesn't match” wording:
  - Bold **Medovník** title in a honey gradient from `#F3DBA2` to `#D79C3E` (matching the server MOTD), with no divider line.
  - Cream message `Verify your access to join the server.` on the first line and the honey-highlighted URL `<siteUrl>/verify` on the second line.
  - A scannable QR code for that same `<siteUrl>/verify` URL (when `siteUrl` is configured and not the example default). `<siteUrl>/verify` starts Discord login, returns to `/app`, syncs the IP automatically and shows “Your IP is updated. You can join the server now.”
  - `qrMode: "text"` (default) appends Unicode full-block QR rows (`█`, coloured white/dark) so vanilla/server-only clients see a picture; the optional client screen replaces the vanilla layout with a fitted honey-framed QR card at any GUI scale. `qrMode: "client"` omits the block rows (styled text only without the client jar); `qrMode: "off"` disables QR.
  - Vanilla clients without the jar show the styled title, message, URL and Unicode QR in the default kick screen. Note that Minecraft's vanilla disconnect screen does not scroll, so with a large GUI scale/auto scale the bottom of a tall block QR can be clipped; install the same jar on the client (fitted QR card) or use a larger window/lower GUI scale if you rely on the server-only QR.
- If the API returns 401/403/5xx, times out or returns invalid JSON, `failOpen: false` denies with “We couldn't verify you right now. Please try again in a moment.”; `failOpen: true` allows. A missing/placeholder `apiKey`/`apiUrl` denies with “Medovník isn't set up yet. Please contact the admin.” unless `failOpen` is true.

**Keep the vanilla whitelist enabled.** The mod only adds the IP layer; it does not replace the whitelist. **Remove or disable any old IP-whitelist mod** so two systems do not fight over login/IP access.

**Offline-mode warning.** If the server runs with `online-mode=false` (common for friends without Minecraft accounts), Mojang does not authenticate nicknames: anyone who knows a whitelisted nick and has a matching IP could connect. The vanilla whitelist plus this mod are the only protection; keep the vanilla whitelist on and do not share account details.

**Real-client staging test still required.** Automated tests cover config, messages, kick text/QR generation and the HTTP client (allow/deny reasons, 401, 500, timeout, malformed JSON, `failOpen`, headers). Before go-live, test with a real Minecraft 1.21.1 client on staging: a linked player with synced IP connects; a different IP or unlinked nick is disconnected with the branded verify screen and QR; scan the QR (or open the `/verify` link) and confirm Discord login ends on `/app` with “Your IP is updated. You can join the server now.”; watch the server log for `ALLOW`/`DENY`. Do not skip this manual step, especially after changing Minecraft/Fabric versions.

## Tests and checks

From the repository root:

```bash
npm run typecheck        # site TypeScript (tsc --noEmit)
npm test                 # site Vitest suite + mod JUnit suite
npm run build            # site Wrangler dry-run bundle + mod jar build
npm run check            # typecheck + test + build
```

Individual targets:

```bash
npm run test:site        # or: make test-site
npm run test:mod         # or: make test-mod   (cd mod && ./gradlew test)
npm run build:site       # or: make build-site (Wrangler deploy --dry-run)
npm run build:mod        # or: make build-mod  (cd mod && ./gradlew build)
```

`npm run art` regenerates the 8 SVG assets in `site/public/assets/art` via the `site` workspace. `npm run build:site` is a Wrangler dry-run bundle (`--outdir dist`), not a deploy; use `npm run deploy:site` to deploy. `npm run dev:session -w site -- --uid ...` is equivalent to `node site/scripts/dev-session.mjs ...`.

## Security and privacy

- **Sessions**: cookie `medovnik_session` is `v1.<base64url(JSON payload)>.<base64url(HMAC-SHA256)>` with payload `{uid, uname, name, avatar, iat, exp}`, HMAC signed with `SESSION_SECRET` (min 32 chars). `HttpOnly`, `SameSite=Lax`, `Path=/`, 30-day TTL; `Secure` only when `PUBLIC_URL` starts with `https://`. Tampered/expired/malformed cookies are treated as logged out (never 500).
- **OAuth**: Authorization Code flow with `scope=identify`; state is random, stored in `medovnik_oauth_state` (`HttpOnly`, `Path=/auth`, 10 min) and compared timing-safely; `next` is restricted to `/app` or `/admin`. Discord access tokens are never stored — only used once to fetch `/users/@me`.
- **CSRF / API**: no CORS headers; all cookie-authenticated mutating API calls (`/api/ip`, `/auth/logout`, admin POST/PATCH/DELETE) require `Content-Type: application/json` and, if an `Origin` header is present, a same-origin `Origin`. `/api/check` is authenticated only by `Authorization: Bearer <PLUGIN_API_KEY>` (constant-time SHA-256 comparison) and takes no cookies. DELETE without JSON content type returns 415.
- **IP visibility and storage**: the Worker stores canonical IPv4 and/or IPv6 with timestamps in D1; IPs are never logged by the Worker. Only the linked player and admins can read them through authenticated APIs. Unlinked Discord users are not stored in D1 (only their signed session cookie exists). The admin can manually set/clear IPv4; previous IPv4 is not erased when the browser IPv4 lookup fails.
- **IP matching**: Worker normalizes IPv4 (strict 4 octets), IPv6 (canonical compressed form, zones stripped) and IPv4-mapped IPv6 (`::ffff:a.b.c.d` → IPv4). Minecraft IPv4 must match exactly; IPv6 matches within the stored `/64` prefix. A browser-supplied IPv4 is accepted only for the caller's own logged-in, admin-linked account, so it cannot grant access to someone else's account.
- **Secrets**: `DISCORD_CLIENT_SECRET`, `SESSION_SECRET`, `PLUGIN_API_KEY` live in `.dev.vars` locally (gitignored) or Wrangler secrets in production. `.dev.vars.example` has placeholders. The mod never logs `apiKey`.
- **Browser hardening**: `_headers` sends CSP (`default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `img-src` includes Discord CDN, `connect-src 'self' https://api4.ipify.org`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy`; `/app*` and `/admin*` are `noindex`. UI JS inserts API strings via `textContent`/DOM APIs, never `innerHTML`.

## Troubleshooting

- **“Your IP doesn't match” / player can't join after changing network** — the friend must open `/app` and let it sync (or click **Update IP**), or the admin can set IPv4 manually. If they use a VPN, the site/browser may see the VPN exit IP while Minecraft connects differently; turn off the VPN, update IP on `/app`, and retry.
- **VPN / split-tunnel** — a VPN can make the browser's public IPv4 (from `api4.ipify.org`) differ from the IP the Minecraft server sees. Use the same network for the site and the game, or have the admin set the IPv4 manually to the address the game server sees. Do not enable VPN on only one of them.
- **IPv4 vs IPv6** — dual-stack browsers may reach Cloudflare over IPv6; then the Worker stores IPv6 plus the IPv4 returned by the browser lookup. IPv6 login matching uses the `/64` prefix (tolerates rotating privacy addresses within one home network); IPv4 is exact. Locally `wrangler dev` always supplies `CF-Connecting-IP: ::1`, so `/api/ip` normally shows `warning: "ipv4_unknown"` unless the browser lookup supplies an IPv4.
- **`ipv4_unknown` / warning on `/app`** — the browser could not get an IPv4 (ad blocker, network/CSP, timeout, VPN). The previous IPv4 is kept (never overwritten with empty). Disable blockers/VPN, ensure `IPV4_LOOKUP_URL` is reachable, then click **Update IP** or ask the admin to set IPv4 manually.
- **Player denied with “Couldn't verify your access through Medovník…”** — fail-closed is active (`failOpen: false`) and the mod could not get a valid 200 JSON response. Check that the server can reach `apiUrl`, the Worker is deployed and healthy, `apiKey` matches `PLUGIN_API_KEY`, and `apiUrl` points at `/api/check`. Server logs show `API rejected credentials (HTTP 401)` or `API request failed: ...` without leaking the key. Do not set `failOpen: true` unless you accept letting players in during outages.
- **Player denied with “Medovník access isn't configured yet…”** — the mod config still has the placeholder `REPLACE_WITH_PLUGIN_API_KEY` or missing `apiUrl`/`apiKey` while `enabled` is true. Edit `config/medovnik-auth.json` and restart.
- **Cookies / login on localhost** — use `http://localhost:8787` consistently (same host and port); `Secure` is off because `PUBLIC_URL` is `http://`, so plain HTTP works. If you set an HTTPS `PUBLIC_URL` locally, the cookie becomes `Secure` and will not be stored over HTTP. OAuth redirect URI must match `PUBLIC_URL + /auth/callback` exactly. Old cookies become invalid after changing `SESSION_SECRET`.
- **404 page** — unknown static paths return `public/404.html` with HTTP 404 and the styled dark bee page; unknown `/api/*` or `/auth/*` paths return JSON 404.
- **CSP error in console after changing `IPV4_LOOKUP_URL`** — update `connect-src` in `site/public/_headers` to include the new origin (and keep `'self'`), then rebuild/redeploy; otherwise the browser blocks the IPv4 lookup and you get `ipv4_unknown`.
- **Admin returns 403** — ensure `ADMIN_DISCORD_IDS` contains the numeric Discord ID (not `@username`) and that you are logged in with that account. `isAdmin` is evaluated per request from config; a restart/redeploy picks up config changes.
- **Local database state** — local D1 lives under `site/.wrangler/` (gitignored). Delete `site/.wrangler/` and run `npm run db:migrate:local` again for a clean local database. Remote data requires `npm run db:migrate:remote` against the real `database_id`.

## Limitations / non-goals

- **No self-service pairing** (no in-game code or request approval): the admin must pre-link each Discord ID ↔ Minecraft username pair.
- **Single server** in the UI/config (`MC_SERVER_ADDRESS` / `MC_SERVER_PORT`); the data model and API do not forbid multiple servers, but there is no multi-server UI.
- No Discord bot, role sync, banning, player tracking, IP history or analytics.
- Does not replace the vanilla whitelist; it only adds the IP check on top of it. Offline-mode servers remain spoofable for anyone who knows a whitelisted nick + matching IP, so keep the vanilla whitelist enabled.
- No client mod is required. The same jar can optionally be installed on clients for the fitted branded kick screen and QR card; without it, vanilla clients still get the styled verify message, highlighted `/verify` URL and (by default) a Unicode block-character QR in the standard disconnect screen.
- IPv6 matching trusts the `/64` network prefix; IPv4 matching trusts the browser-supplied IPv4 lookup when Cloudflare sees IPv6 (limited to the linked account; admin can override).
- Real Discord OAuth with production credentials, real Minecraft client login against a staging server, and Cloudflare account/D1/domain deployment credentials are environment-specific and must be verified outside this repository (see the staging test note above).
