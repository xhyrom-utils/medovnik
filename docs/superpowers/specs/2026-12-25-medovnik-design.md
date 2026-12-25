# Medovník — Discord ↔ IP access for the Fabric server

Date: 2026-12-25
Status: approved 2026-12-25 (with a hero lead adjustment — no “Sign in with Discord, update your IP and you can play…” wording). Design review: no blocking questions.

## 1. Purpose and why

Medovník is a private Minecraft server for a group of friends. Not everyone owns Minecraft, so access is protected by the vanilla whitelist and an IP whitelist. When someone's IP address changes, the admin has to edit the list manually — that is exactly what we want to eliminate.

The goal is a simple website where a friend signs in with Discord, their current IP is stored against their Minecraft username, and the server lets them in on connect without any admin intervention. The admin only pre-links the Discord account to the Minecraft username (that was the user's choice).

The server runs on **Minecraft 1.21.1 / Fabric**. The website runs on Cloudflare (Worker + D1 + static assets). The game server pulls the verification result itself — no new ports and no hosting panel access.

## 2. Goals, non-goals, anti-goals

**Goals**

- A friend with an already linked account signs in with Discord and their current IP is saved without any further clicking (the manual refresh button remains).
- The admin manages Discord ↔ Minecraft username pairs on the website: add, remove, or manually edit an IP.
- The Fabric mod verifies the nick + IP against the Worker at login and, on denial, shows a clear English message with a link to the website.
- The website is in English, works on mobile and desktop, is accessible and visually memorable: a pixel-art gingerbread heart, Slovak gingerbread, no generic SaaS dashboard.
- No real secrets in the repository; everything is configured through Wrangler / `.dev.vars`.

**Non-goals (first version)**

- Public server, registrations, payments, game accounts, recovery, 2FA beyond Discord.
- Self-service account pairing (in-game code / request approval) — the admin adds pairs in advance.
- Discord bot, role sync, banning.
- Multiple servers at once (the API design and database table don't forbid it, but the UI is for one server).
- Player tracking, statistics, IP history, analytics.

**Anti-goals**

- Not showing other people's IPs; only the owner and the admin see an IP.
- Not trusting a nick or IP “just because” it came from an unauthenticated user.
- Not replacing the vanilla whitelist; the mod only handles the IP layer.
- Not requiring players to install anything on their client.
- Not giving the admin more manual work on every IP change.

## 3. Constraints and environment facts

- A Cloudflare Worker cannot send raw TCP, so it cannot call RCON; the hosting provider (Eternyx or another panel) may not have a public API. Hence the **pull model**: Fabric mod → HTTPS → Worker.
- Fabric 1.21.1, Java 21, Yarn mappings `1.21.1+build.3`, Fabric Loader. The mod is server-side only; the player's client needs nothing.
- Discord OAuth2 Authorization Code flow, scope `identify`. The exact callback URL must be registered in the Discord Developer Portal.
- A browser may reach the Worker over IPv6 (dual-stack) while Minecraft connects over IPv4. That is why we store both IPv4 and IPv6.
- At design time the repository was not yet a git repository; the documents live in `docs/` and were not committed.

## 4. Approaches considered

1. **How to make the server respect the IP**
   - *Pull via a Fabric mod (chosen)*: the mod asks the Worker at login. No extra port, no panel access, works on any hosting that allows uploading a mod.
   - *RCON / push from the Worker*: a Worker cannot do raw TCP; we would also need an RCON port and password. Rejected.
   - *Syncing the file of an existing IP whitelist mod over SFTP*: requires SFTP access in Cloudflare Workers and is fragile (file format, restarts). Rejected.

2. **Storage**
   - *Cloudflare D1 (chosen)*: a free relational SQLite database; simple lookup by nick, unique Discord ID, list for the admin.
   - *KV*: would need a second index `nick → discord_id` for `/api/check` and manual consistency maintenance; the player list for the admin is cumbersome. Rejected.

3. **First Discord ↔ Minecraft username link** (user's decision)
   - *Admin adds the pair in advance (chosen)*: simplest and safest. The admin enters the Minecraft username + Discord ID in `/admin`; the player then signs in and the IP is saved automatically.
   - *Self-service in-game code*: more convenient for the player, but the mod would have to handle commands and temporarily allow unlinked players. Future extension.
   - *Request approval on the website*: middle ground; unnecessary when the admin knows the nicks anyway. Future extension.

4. **IPv4 capture**
   - *CF-Connecting-IP if it is IPv4; otherwise IPv4 from `api4.ipify.org` sent by the browser (chosen)*: covers dual-stack without extra DNS configuration. The client-supplied IP is used only for the caller's own signed-in, admin-linked account, so it cannot be used to gain access to someone else's account.
   - *A dedicated IPv4-only subdomain (A record without AAAA)*: cleaner, but requires a DNS change. The lookup URL is configurable, so it can be switched later.

5. **Frontend**
   - *Static multi-page HTML + hand-written CSS + a little vanilla JS on Workers Assets (chosen)*: fast, no framework, full control over the pixel-art visuals, minimal dependencies.
   - *React/Vite SPA*: unnecessary weight for three pages. Rejected.

## 5. Architecture

```
┌────────────────────┐   OAuth (browser)       ┌──────────────────────────┐
│  Friend / Admin    │ ─────────────────────► │  Discord OAuth2          │
│  (web, mobile, PC) │ ◄───────────────────── │  (scope: identify)       │
└─────────┬──────────┘                        └──────────────────────────┘
          │ HTTPS (session cookie)
          ▼
┌───────────────────────────────────────────────────────────────────────┐
│  Cloudflare Worker  "medovnik"                                        │
│  • static pages: / , /app , /admin                                    │
│  • /auth/login , /auth/callback , /auth/logout                        │
│  • /api/me , /api/ip , /api/config                                    │
│  • /api/admin/players (session + admin)                               │
│  • /api/check (Bearer PLUGIN_API_KEY, for the Fabric mod)             │
│  • D1: players table                                                  │
└───────────────────────────────▲───────────────────────────────────────┘
                                │ HTTPS POST /api/check {mcName, ip}
                                │ Authorization: Bearer <PLUGIN_API_KEY>
┌───────────────────────────────┴───────────────────────────────────────┐
│  Fabric 1.21.1 server  "Medovník"                                     │
│  • vanilla whitelist (stays enabled)                                  │
│  • mod Medovnik Auth (medovnik_auth): mixin before login success     │
│    → allow / deny with a reason; deny = disconnect with English copy  │
└───────────────────────────────────────────────────────────────────────┘
```

Repository:

```
site/    Cloudflare Worker + static website + migrations + tests
mod/     Fabric 1.21.1 mod (Gradle Kotlin DSL, Yarn mappings, mixin)
docs/    this specification and later the plan
README.md
```

## 6. Data and relations

D1 migration `site/migrations/0001_init.sql`:

```sql
CREATE TABLE players (
  mc_name              TEXT PRIMARY KEY COLLATE NOCASE, -- displayed nick, compared case-insensitively
  discord_id           TEXT NOT NULL UNIQUE,            -- Discord snowflake
  discord_username     TEXT,                            -- snapshot from the last login
  discord_display_name TEXT,
  discord_avatar       TEXT,                            -- Discord avatar hash
  ipv4                 TEXT,                            -- canonical dotted-quad, e.g. 85.248.12.34
  ipv6                 TEXT,                            -- canonical compact IPv6 (if the Worker saw one)
  ip_updated_at        TEXT,                            -- ISO 8601 UTC
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  last_login_at        TEXT
);
CREATE INDEX idx_players_discord_id ON players(discord_id);
```

- Minecraft username: 3–16 characters `[A-Za-z0-9_]` (Java nick), stored as the admin entered it, compared case-insensitively. Discord ID: `^\d{17,20}$`.
- One nick = at most one Discord account; one Discord account = at most one nick. Conflicts return 409 with a specific English message.
- An unknown (unlinked) Discord user is not stored in the DB; their session exists only in the signed cookie.
- On every Discord login, the `discord_username`, `discord_display_name`, `discord_avatar`, and `last_login_at` snapshot is refreshed for an existing pair.

## 7. Flows

### 7.1 Admin adds a friend

1. The admin opens `/admin` and signs in with Discord (redirect back to `/admin`).
2. They fill in the Minecraft username, Discord ID, and optionally IPv4. They submit “Add player”.
3. The player appears in the list (without an IP or with the manually entered IP).
4. The admin gets the Discord ID from the friend: an unlinked friend sees it on `/app` with the “Copy my Discord ID” button. The admin can also find it in Discord (Developer Mode → Copy User ID). The helper text is right in the admin page.

### 7.2 Friend's first sign-in

1. The friend clicks “Sign in with Discord” → Discord consent → `/auth/callback` → session cookie → redirect to `/app`.
2. If they are not linked yet, `/app` shows the state “This Discord isn't linked yet.” + their Discord name and ID to copy + the instruction to send the admin their nick and ID. The “Check again” button (and returning to the tab) refreshes the state without signing out.
3. Once the admin adds them, `/app` finds them. It automatically starts syncing the IP (fetch IPv4 + `POST /api/ip`) and shows the stored IP + “You can play.”

### 7.3 IP change (normal scenario)

1. The friend opens the website. With a valid session, the primary CTA on the home page changes to “Open my profile”; otherwise they sign in with Discord.
2. `/app` always syncs the IP automatically on load (if the account is linked). The “Update IP” button does the same manually.
3. Done — the admin does nothing.

### 7.4 Joining the game

1. The player connects. After the vanilla login completes (and the vanilla whitelist, if enabled), the mod calls `POST /api/check` before sending `login success`.
2. The Worker finds the player by `mcName` and compares the IP:
   - IPv4 or IPv6 match (IPv6 within `/64`) → `allow: true`;
   - unknown nick → `not_linked`;
   - known nick without an IP → `no_ip`;
   - mismatched IP → `ip_mismatch`.
3. On denial, the mod disconnects the player with an English message matching the reason (it includes the website URL). On an API outage/error, behavior depends on `failOpen` in the mod config; default is `false` (better to let nobody in than anyone) with the message “Couldn't verify your access through Medovník. Please try again in a moment, or contact the admin.”
4. The mod logs every decision (nick, IP, result, reason).

## 8. API contract

All JSON responses have `Cache-Control: no-store`. Errors have the shape `{ "error": "code", "message": "English message" }`.

| Method | Path | Protection | Input | Output |
|---|---|---|---|---|
| GET | `/auth/login?next=/app\|/admin` | — | — | 302 to Discord, sets `medovnik_oauth_state` (HttpOnly, 10 min) |
| GET | `/auth/callback` | state cookie | `code`, `state` | Verifies state, exchanges code, fetches `/users/@me`, sets session, 302 to `next`; error → 302 `/app?auth_error=1` |
| POST | `/auth/logout` | session + same-origin | — | Deletes session, `{ok:true}` |
| GET | `/api/me` | optional session | — | `{authenticated, user?, isAdmin, linked?, config}` |
| POST | `/api/ip` | session + linked account | `{ipv4?}` | `{ipv4, ipv6, ipUpdatedAt, warning?}` |
| GET | `/api/admin/players` | session + admin | — | `{players:[…]}` |
| POST | `/api/admin/players` | session + admin | `{mcName, discordId, ipv4?}` | 201 `{player}` / 400 / 409 |
| PATCH | `/api/admin/players/:mcName` | session + admin | `{ipv4: string\|null}` | 200 `{player}` |
| DELETE | `/api/admin/players/:mcName` | session + admin | — | 200 `{ok:true}` |
| POST | `/api/check` | `Authorization: Bearer <PLUGIN_API_KEY>` | `{mcName, ip}` | 200 `{allow, reason?, mcName?}`; 401/400 error |
| GET | `/api/config` | — | — | `{serverAddress, serverPort?, ipv4LookupUrl}` (no secrets) |

Details:

- `/api/me`: `user = {id, username, displayName, avatarUrl}`; `linked = {mcName, ipv4, ipv6, ipUpdatedAt, linkedAt}` or `null`; `config = {serverAddress, serverPort?, ipv4LookupUrl}`. `isAdmin` is computed from `ADMIN_DISCORD_IDS` on every request.
- `POST /api/ip`:
  - `observed = CF-Connecting-IP` normalized. If it is IPv4, store it (authoritative) and ignore `ipv4` from the body. If `observed` is IPv6, store `ipv6` and `ipv4` from the body (if syntactically valid). If `observed` is missing (local development), use `ipv4` from the body.
  - If the new IPv4 cannot be determined (e.g. ipify failed or is blocked), the **previous stored IPv4 is not erased**; the response includes `warning: "ipv4_unknown"`. It is likewise not erased if the new value would be empty.
  - `ip_updated_at` changes when a new value (IPv4 or IPv6) is stored.
  - If there is nothing to store (only IPv6 observed and no IPv4 from the body), IPv6 is stored; the UI warns that IPv4 could not be detected.
- `/api/check`: `mcName` trim + case-insensitive lookup. `ip` is normalized (IPv4-mapped IPv6 → IPv4). Match: IPv4 exact; IPv6 exact or the same first `/64` prefix. `reason` is a machine code, `message` is not needed (the mod has its own messages).
- Mutating `/api/*` (except `/api/check`) require `Content-Type: application/json` and, if `Origin` is present, it must equal the request origin. No CORS headers.
- `/api/check` uses a constant-time Bearer token comparison (SHA-256 + timing-safe comparison). Missing/wrong token → 401 without details.
- `GET /auth/logout` does not exist (state changes only via POST).

## 9. Session and security

- Session cookie `medovnik_session`: value `v1.<base64url(payload)>.<base64url(HMAC-SHA256)>`, payload `{uid, uname, name, avatar, iat, exp}`. Signed with `SESSION_SECRET` (min. 32 characters). `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age` 30 days, `Secure` only if `PUBLIC_URL` is `https`.
- Verification: signature, expiration, payload shape. Invalid cookie = signed out (never a 500).
- OAuth `state`: random 32-byte hex in the `medovnik_oauth_state` cookie together with `next` (only `/app` or `/admin`). The callback compares the state and deletes the cookie. `next` is never taken directly from the query without validation.
- The Discord token is never stored; it is used only for `/users/@me` during the callback.
- CSRF: `SameSite=Lax` + JSON content-type + `Origin` check. CSRF via a plain HTML form does not pass.
- HTML headers: `Content-Security-Policy` (self, `https://api4.ipify.org` allowed, no inline scripts except allowed ones; styles self), `Referrer-Policy: strict-origin-when-cross-origin`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Permissions-Policy`. Admin pages are `noindex`. If Workers Assets cannot set headers for static files, we add them via `_headers` or meta tags + a Worker route.
- Secrets: `DISCORD_CLIENT_SECRET`, `SESSION_SECRET`, `PLUGIN_API_KEY` as Wrangler secrets; `DISCORD_CLIENT_ID`, `ADMIN_DISCORD_IDS`, `PUBLIC_URL`, `MC_SERVER_ADDRESS`, `IPV4_LOOKUP_URL` as vars. `.dev.vars` is in `.gitignore`; the repository contains only `.dev.vars.example`.
- If required configuration is missing, the Worker returns 500 with a `configuration error` log (without leaking values); `/api/config` always works.
- The Worker never logs IP addresses (except possible error states without an IP); the admin sees them only through the authenticated API.

## 10. IPv4 / IPv6 rules

- Normalization:
  - IPv4: exactly 4 octets 0–255, no leading zeros (“01” is invalid), no port.
  - IPv4-mapped IPv6 `::ffff:a.b.c.d` → IPv4 `a.b.c.d`.
  - IPv6: expand `::`, optionally embedded IPv4, strip the `%eth0` zone, output in canonical compact form (lowercase, longest zero run shortened to `::`).
- Client (browser) during sync:
  1. `GET /api/config` (or already in `/api/me`) → `ipv4LookupUrl`.
  2. `fetch(ipv4LookupUrl, {cache:"no-store", signal: AbortSignal.timeout(3500)})`; parse `{ip}` or plain text. Note: `api4.ipify.org?format=json` returns `{ip:"..."}`.
  3. `POST /api/ip {ipv4: detected or undefined}`. Even if the lookup fails, the request is sent (the Worker may have an IPv4 from CF).
- Game connection: Fabric provides `InetSocketAddress.getAddress().getHostAddress()` (without the port). The mod sends the IP as it sees it; the Worker normalizes it.
- IPv6 matching within `/64`: tolerant of rotating privacy addresses on a home network. Even if someone abused this within the same `/64`, the account is still bound to a specific nick and the vanilla whitelist.

## 11. Visual design

**Idea.** Slovak gingerbread hearts: dark honey pastry, white royal icing, hearts, cinnamon and honey tones. Not the Czech layered cake. The visual is “a gingerbread heart from a fair that ended up in a pixel inventory”: one large hand-drawn pixel-art gingerbread heart with icing and a miner's pickaxe as the hero, surrounded by a dark rye background with a honey glow and subtle dither. The rest of the page is disciplined and functional.

**Palette (tokens).**

| Token | Hex | Usage |
|---|---|---|
| `--dough-950` | `#1D0F0A` | main dark background |
| `--dough-900` | `#2A160E` | sections, navbar |
| `--dough-800` | `#3C2015` | dark panels, hover |
| `--crust-700` | `#6A3418` | dark accents, pixel-art outlines |
| `--honey-500` | `#E89A2E` | primary actions, accents |
| `--honey-300` | `#FFC85C` | hover, highlight, numbers |
| `--icing-50` | `#FFF6E6` | light text, cards, icing |
| `--icing-200` | `#F0DDC0` | secondary text on dark |
| `--poppy-500` | `#C93B47` | errors, denial, important warnings |
| `--mint-400` | `#8FD3B0` | success, allowed IP, online |
| `--sky-400` | `#9DD4EF` | links/info on dark (ribbon blue) |

Contrast: text on dark is `--icing-50`/`--icing-200`; on honey buttons, dark `--dough-950` (contrast > 7:1). Status colors are never conveyed by color alone — always also by icon/text.

**Typography.**

- Display and headings: **Pixelify Sans** 600–700 (self-hosted woff2, latin + latin-ext). Wordmark “Medovník”, H1/H2, step numbers, the IP address in the card, and buttons may use Pixelify 600 for a game feel; check longer button text for readability, optionally use Bricolage 700.
- Body and UI: **Bricolage Grotesque** 400–700, `font-variation-settings` subtly playful; `font-variant-numeric: tabular-nums` for IPs and timestamps.
- Scale: H1 `clamp(3rem, 8.5vw, 6.75rem)` / line-height 0.95; H2 `clamp(2rem, 4.5vw, 3.25rem)`; H3 1.25rem; body 1.0625–1.1875rem / 1.6; small text 0.875rem. Line length max 68ch.
- No all-caps headings, no decorative “eyebrow” labels, no serif display fonts, no “→” at the end of button text.

**Layout and composition.**

- **Home `/`** (desktop 12-column grid, max 1240 px):
  - Top bar: pixel heart logo + “Medovník” (left); links “How it works”, sign in / avatar (right). No hamburger menu; on mobile the links fit or “How it works” is hidden and the CTA remains.
  - Hero: left text (H1 “Medovník remembers you.”, lead, CTA “Sign in with Discord” + text link “How it works”, small note about IP privacy); right a large pixel-art heart with an “IP allowed” tag and a bee. The heart is the largest and most prominent element on the page.
  - Block honey transition (pixel drips) into the light “How it works” section on an icing background. One “recipe sheet” with three steps (a real sequence, hence numbers 1–3), pixel-art icons, and icing-“stitched” dividers between steps.
  - Dark “Frequently asked questions” section (4 items, `<details>`): VPN, another network, who sees the IP, do I have to do this every time? No card grid; separated by honey-dot lines.
  - Footer: small wordmark, the sentence “A private Minecraft server for our friends.”, links “Admin” and “Sign in”.
  - Wireframe:

```
┌──────────────────────────────────────────────────────────────┐
│ ♥ Medovník                    How it works         [Sign in] │
│                                                              │
│  Medovník remembers           ┌────────────────────────┐     │
│  you.                         │   ██ pixel heart ██    │     │
│  A private Minecraft server   │   with icing and pick  │     │
│  for our friends...           │        [IP: ... ✓]     │     │
│  [Sign in with Discord]       └────────────────────────┘     │
│  How it works     Only you and the admin can see your IP.    │
├──────────── pixel honey drips ───────────────────────────────┤
│  (icing section)  How it works                               │
│  ┌─ recipe sheet ────────────────────────────────────────┐   │
│  │ ① Discord      ② IP saves itself      ③ Join and play │   │
│  └───────────────────────────────────────────────────────┘   │
├──────────────────────────────────────────────────────────────┤
│  Frequently asked questions (details)                        │
│  Footer                                                      │
└──────────────────────────────────────────────────────────────┘
```

- **Profile `/app`**: dark background, on the left a heading + “pass” (an icing card with gingerbread trim): Minecraft username, Discord name, stored IP in large type, “last updated”, primary button “Update IP”, server address with “Copy address”. On the right a smaller heart (same art, different crop) and the small note “Only you and the admin can see your IP.” States:
  - loading: skeleton with the text “Loading your profile…”;
  - signed out: invitation to Discord login (“This profile is for signed-in players.”, “Sign in with Discord”);
  - unlinked: card “This Discord isn't linked yet.” + Discord name, ID, “Copy my Discord ID” button, instructions for the admin, “Check again” button;
  - linked: automatic sync; success = green stamp “Done!” + IP; warning `ipv4_unknown` = subtle honey strip with explanation; error = poppy strip with “Try again”;
  - successful update via the button: toast “IP updated” plus brief pixel confetti (reduced-motion: no movement).
- **Admin `/admin`**: same bar + “Admin” badge. Heading “Players”, short description. Card with the “Add player” form (Minecraft username, Discord ID, optional IPv4) and a helper `<details>` “Where do I find the Discord ID?”. Player list: table on desktop / cards on mobile: nick + Discord (@handle or ID), IP, updated, actions “Edit IP” (inline field + Save/Cancel) and “Remove” (two-step “Remove this player?” → Remove / Cancel). Empty state with guidance. Form error messages are specific (nick duplicate, Discord duplicate, invalid format). A non-admin sees “This page is for the admin only.” and a “Back home” link.
- **404**: simple dark page with a pixel bee and a “Back home” button (“This page doesn't exist.”).

**Pixel art.**

- All pixel-art images are our own, drawn on a grid and exported as static SVG with `shape-rendering="crispEdges"` (no blurry scaling, no external images). The generator script in `site/scripts/` is the source of truth for the heart, bee, step icons and other details.
- Heart: 41×39 grid (including one empty row below the tip); dark outline, baked honey body with highlights, white icing as a border + inner ornament (pixel pickaxe, dots, small red berries). No text in the SVG; the “IP allowed” tag is HTML above the image.
- Bee: tiny 15×12, honey stripes, white wings; on the home page it gently flies around the heart (CSS animation in `steps()`), respects `prefers-reduced-motion`.
- Other icons (Discord, refresh, copy, check, trash, clock, pickaxe) are small pixel SVGs / icon font via our own `<svg>` symbols, on a uniform 1px grid.
- No emoji as icon substitutes; no generated “AI” images.

**Motion.**

- On home load, one orchestrated sequence: the heart “lands” in pixel steps, the bee flies in, text appears without a fade for every block. Duration < 900 ms, `prefers-reduced-motion: reduce` disables everything.
- Hover/focus: hard offset shadow shifts (button “press”), no smooth shadows; visible focus ring (`outline: 3px solid var(--sky-400)` with offset).
- Dashboard state changes respond to the action (stamp, confetti).

**Accessibility.**

- Semantic landmarks, skip link, one `h1` per page, visible focus, `aria-live="polite"` for status messages, `aria-busy` on buttons during a request, contrast min. 4.5:1 for text, 3:1 for large elements, click targets min. 44×44 px. Respect `prefers-reduced-motion`. `<details>` for the FAQ and the helper. No info conveyed by color alone. Animated elements are `aria-hidden`.

**Copy (en).** Active voice, short sentences, natural English; the UI is `<html lang="en">`. Button and result use the same wording: “Update IP” → “IP updated”; “Copy address” → “Address copied”. Errors say what happened and what to do. Examples:
- H1: “Medovník remembers you.”
- Lead: “A private Minecraft server for our friends. When your IP changes, you no longer have to message the admin — Medovník remembers it.”
- Unlinked state: “This Discord isn't linked yet. Send the admin your Discord ID and Minecraft username. Once they add you, click Check again.”
- In-game denial (`ip_mismatch`): “Your IP doesn't match the IP saved for {nick}. Sign in at {url} to update it.”
- Denial `not_linked`: “This Minecraft username isn't linked through Medovník. Sign in at {url}.”
- Denial `no_ip`: “We don't have an IP saved for {nick} yet. Sign in at {url} to update it.”

## 12. Fabric mod (`Medovnik Auth` / `medovnik_auth`)

- Meta and build: `fabric.mod.json` has id `medovnik_auth`, name `Medovnik Auth`, package `dev.xhyrom.medovnik.auth` (mixin package `dev.xhyrom.medovnik.auth.mixin`), main class `MedovnikAuth`, environment `server`, entrypoint `"main": ["dev.xhyrom.medovnik.auth.MedovnikAuth"]` (a main-stage `ModInitializer`, not `server`), mixin config `medovnik-auth.mixins.json`, and depends `fabricloader >=0.16.0`, `minecraft ~1.21.1`, `java >=21`. Fabric API is not needed (the mixin suffices); if it were needed it would belong in dependencies. The build uses Kotlin DSL (`build.gradle.kts`, `settings.gradle.kts`), classic `fabric-loom` 1.11-SNAPSHOT (resolved 1.11.8), Gradle 8.14.4 wrapper, Yarn `1.21.1+build.3`, Fabric Loader 0.20.1, Java 21, archives name `medovnik-auth`, Maven group `dev.xhyrom.medovnik.auth`. The jar is `mod/build/libs/medovnik-auth-1.0.0.jar`.
- Mixin `ServerLoginNetworkHandlerMixin` (Yarn 1.21.1+build.3):
  - `@Inject(method = "sendSuccessPacket", at = @At("HEAD"), cancellable = true)` with parameter `GameProfile profile`.
  - In try/catch: `MedovnikAuth.check(profile.getName(), ip)` (delegating to `CheckService.check`). If `allow == false` (or error and `!failOpen`), `disconnect(Text.literal(message))` and `ci.cancel()`.
  - Runs on the Netty login thread, not the main server thread; the HTTP call is synchronous with timeout `timeoutMs` (default 3000 ms, used for connect and request; valid range 100–30000). With a small number of players, blocking at login is acceptable.
  - `connection` is package-private in `ServerLoginNetworkHandler` (mixin `@Shadow`), the address comes from `connection.getAddress()`, with a fallback for an unresolved `InetSocketAddress`; extract the IP with `getAddress().getHostAddress()` when resolved.
  - Implementer note: verify the exact method name and signature against Yarn 1.21.1+build.3 after the first Loom run; `sendSuccessPacket` is private and is called from `tickVerify`/`tick` after a successful login. If it were missing in 1.21.1, the alternative is a mixin on `PlayerManager#onPlayerConnect` before adding the player.
- Configuration `config/medovnik-auth.json` (Gson, created with defaults on first start):
  ```json
  {
    "enabled": true,
    "apiUrl": "https://medovnik.example.sk/api/check",
    "apiKey": "REPLACE_WITH_PLUGIN_API_KEY",
    "siteUrl": "https://medovnik.example.sk",
    "timeoutMs": 3000,
    "failOpen": false
  }
  ```
  If `enabled=false`, the mod only logs that it is disabled. If `apiUrl`/`apiKey` are missing, behavior follows `failOpen` plus a clear log.
- HTTP: `java.net.http.HttpClient`, `POST`, `Content-Type: application/json`, `Authorization: Bearer`, `Accept: application/json`. Body `{"mcName":"...","ip":"..."}`. Parse 200 responses with Gson (`allow`, `reason`); 401/403 = configuration error (log warning, fail policy); 5xx/timeout/invalid JSON = `unavailable`. Never log `apiKey`.
- Messages (`Text.literal`, optionally with a red “Medovník” prefix):
  - `not_linked`, `no_ip`, `ip_mismatch` per section 11 with `{nick}` and `{url}` (no trailing slash).
  - `unavailable`: “Couldn't verify your access through Medovník. Please try again in a moment, or contact the admin.”
  - `missingConfig`: “Medovník access isn't configured yet. Please contact the admin.”
  - `disabled`: no action.
  - Unknown reasons fall back to: “Access through Medovník was denied. Sign in at {url} and check your account.”
- IP normalization and `/64` matching live exclusively in the Worker; the mod sends the address as it sees it (`getHostAddress()`) and relies on the API decision. Tests: JUnit for `Config`, message selection (`Messages`), response parsing and the HTTP client (`CheckService`) via the JDK's `com.sun.net.httpserver.HttpServer` (no extra dependency) — allow, `not_linked`, `no_ip`, `ip_mismatch`, 401, 500, timeout, invalid JSON, `failOpen`, and request headers. The mod test suite currently has 29 tests. The final `./gradlew build` must pass. Deployment: copy `mod/build/libs/medovnik-auth-1.0.0.jar` (or `medovnik-auth-<ver>.jar`) into `mods/` on the server, add the config, restart. Recommendation: remove/disable the original IP whitelist mod before deploying so they don't conflict; keep the vanilla whitelist enabled.

## 13. Configuration and deployment

- `site/wrangler.jsonc`: D1 binding `DB`, assets `./public`, `compatibility_date`. Placeholder `database_id` for local development; on deployment run `wrangler d1 create medovnik-db` and replace it.
- Vars: `PUBLIC_URL` (no trailing slash), `DISCORD_CLIENT_ID`, `ADMIN_DISCORD_IDS` (comma-separated), `MC_SERVER_ADDRESS` (optional; if empty, the UI does not show the server address), `MC_SERVER_PORT` (optional, default 25565 and hidden when default), `IPV4_LOOKUP_URL` (default `https://api4.ipify.org?format=json`).
- Secrets: `DISCORD_CLIENT_SECRET`, `SESSION_SECRET`, `PLUGIN_API_KEY`.
- Discord Developer Portal: application, OAuth2 redirect `https://<domain>/auth/callback` (plus `http://localhost:8787/auth/callback` for development).
- Local: `npm install`, `npm run db:migrate:local`, `npm run dev` → `http://localhost:8787`. Without real Discord credentials OAuth doesn't work; tests and a signed dev session cookie (a helper script, not a production route) serve for visual development and API tests.
- Deployment: `wrangler d1 migrations apply medovnik-db --remote`, `wrangler secret put ...`, `wrangler deploy`. Custom domain as desired; `PUBLIC_URL` must match the redirect URI.
- The README will have the exact procedure, including Discord ID, testing with `curl`, and mod installation.

## 14. Error states and edge cases

- Discord OAuth cancelled / invalid state / code exchange fails → redirect `/app?auth_error=1`; the UI banner reads “Discord sign-in didn't finish. Please try again.”
- Session expired / corrupted → `/app` appears signed out; no error page.
- `ipify` unavailable / blocked by an ad blocker → `{}` is sent; if CF sees IPv4 it is saved; otherwise a warning and the previous IPv4 remains.
- The player is linked but has no IP yet (the admin added them and they haven't signed in) → in game `no_ip`, the message sends them to the website: “We don't have an IP saved for {nick} yet. Sign in at {url} to update it.”
- The admin removes a player during their session → `/api/me` immediately returns `linked: null`; in game `not_linked`: “This Minecraft username isn't linked through Medovník. Sign in at {url}.”
- D1 outage → API returns 500 `{error:"server_error"}` with “Something went wrong. Please try again.” (or the configuration-error message); the mod follows `failOpen`.
- Duplicate nick (case-insensitive) or Discord ID → 409 with the conflicting name and the matching English message: `nick_taken` “This Minecraft username is already linked to another account.” / `discord_taken` “This Discord account is already linked to the nick {mcName}.”
- Discord avatar missing → `avatarUrl: null`, the UI uses a pixel default avatar.
- Double-click / repeated form submission → the button is disabled during the request (`aria-busy`), admin create is idempotently protected by 409.
- The server runs in offline mode (an assumption, since not everyone owns Minecraft): the vanilla whitelist + our mod are the only protection; be aware that without the vanilla whitelist, nicks are spoofable. The README emphasizes this.

## 15. Testing and verification

**Worker/web (Vitest):** the site test suite currently has 95 tests.

- Unit: IPv4/IPv6 normalization (including `::ffff:`, compression, zone, invalid forms), `/64` matching, nick and Discord ID validation, session signing/expiration/tampering, constant-time token comparison, `ipv4`/`ipv6` selection in `/api/ip`.
- Integration (Hono `app.request` + D1 test DB, ideally `@cloudflare/vitest-plugin`; fallback: isolated D1 via Miniflare / `wrangler dev` + curl): OAuth login → callback (mocked Discord fetch) → cookie → `/api/me`; admin create/patch/delete + 401/403/409; `/api/ip` auto-sync and warning; `/api/check` allow / not_linked / no_ip / ip_mismatch / 401; CSRF check; config.
- Build: `npm run typecheck`, `npm test`, `npm run build` (wrangler deploy --dry-run).
- Visual: local `wrangler dev`, Playwright screenshots of landing/app/admin at 1440px and 390px, check console, contrast, focus, reduced-motion. A manual OAuth test won't be possible without real Discord credentials — it will be marked in the README as a user step.

**Fabric mod:** the mod test suite currently has 29 JUnit tests.

- `./gradlew test` (JUnit) and `./gradlew build`; verify that the mixin applies (dev server `./gradlew runServer` at least through startup or `build` without errors; accept the EULA locally only, don't commit worlds).
- Verification of a real player connection is manual on a staging server (requires a Minecraft client) — procedure in the README.

## 16. Open items for deployment (not for development)

- Domain / `PUBLIC_URL` and server address `MC_SERVER_ADDRESS`.
- Real Discord application values, admin Discord ID, secrets, and D1 `database_id`.
- Whether the original IP whitelist mod is removed (we recommend yes) and whether the vanilla whitelist is enabled.
- Whether the hosting provider allows uploading a custom mod (assumed yes — a Fabric server with custom mods).

## 17. What remains for the implementer

- Exact file layout in `site/` and `mod/`, styling to the final pixel-art look per section 11, SVG art generation.
- Choosing and setting up the test stack for the Worker with D1 (@cloudflare/vitest-plugin or equivalent) and handling any Wrangler/Assets details (html_handling, headers).
- Verifying the mixin target in Fabric 1.21.1 and, if needed, the alternative via `PlayerManager#onPlayerConnect`.
- Helper scripts (dev session cookie, seed, art generation) and the README.

## 18. Post-implementation addendum — English UI, kick-screen styling, QR and `/verify`

After the initial implementation, the product was refined as follows (all shipped and tested):

- **English only**: the website, API error messages, admin/profile screens, 404 page, mod kick messages, README and configuration examples are English; `<html lang="en">`. The brand name keeps its diacritic (“Medovník”); the mod's registered name is **Medovnik Auth**. The UI says **Minecraft Username** (admin form example: `steve`) and JSON/API field names remain unchanged.
- **Mod rename and build**: mod id `medovnik_auth`, package `dev.xhyrom.medovnik.auth`, main class `MedovnikAuth`, entrypoint `main`, config `config/medovnik-auth.json`, mixin config `medovnik-auth.mixins.json`, jar `medovnik-auth-1.0.0.jar`. Gradle uses Kotlin DSL (`build.gradle.kts`, `settings.gradle.kts`) with classic Loom 1.11.8, Gradle 8.14.4, Yarn `1.21.1+build.3`, Loader 0.20.1, Java 21. ZXing core 3.5.3 is bundled (Apache-2.0) for local QR generation.
- **Simpler kick message**: all normal deny reasons (`not_linked`, `no_ip`, `ip_mismatch`) now show the same clean prompt, without technical “IP doesn't match” wording:
  - Line 1: `Verify your access to join the server.`
  - Line 2: `<siteUrl>/verify` (highlighted).
  - Title: bold **Medovník** with the MOTD honey gradient `#F3DBA2 → #D79C3E`; message in cream `#FFF6E6`; URL in bold honey `#FFC85C`; no dashed divider. API-unavailable and missing-config messages were shortened accordingly.
- **QR code**:
  - Encodes `<siteUrl>/verify` (not the site root). `/verify` is a Worker endpoint that 302s to Discord OAuth and returns to `/app`, where the IP is synced automatically and the page confirms “Your IP is updated. You can join the server now.”
  - `qrMode` config: `text` (default) appends Unicode full-block QR rows to the vanilla kick message and marks the text with zero-width characters; `client` omits visible blocks; `off` disables QR. No QR is added when `siteUrl` is blank or still the example default.
  - **Server-only / vanilla**: the Unicode block QR renders and is scannable from a real vanilla 1.21.1 disconnect screen (verified by decoding an actual in-game screenshot at GUI scale 2). Minecraft's vanilla disconnect screen does not scroll, so a tall QR can be clipped at default auto GUI scale; the optional client jar always fits it.
  - **Optional client jar**: the same jar (`environment: "*"`) installed on a client detects the zero-width marker, replaces the vanilla disconnect grid with a custom branded layout (gradient title, message, highlighted URL) and draws a fitted honey-framed QR card at any GUI scale. Verified in a real 1.21.1 client at auto GUI scale; the screenshot's QR decoded to the `/verify` URL. Vanilla clients without the jar keep the standard disconnect screen.
- **Worker routing fix**: `wrangler.jsonc` sets `assets.run_worker_first` for `/verify`, `/auth/*`, `/api/*` so browser navigations reach the Worker instead of static 404 handling (OAuth login/callback and `/verify` links work end to end).
- **Demo/local data**: local demo rows use Minecraft-style names (Steve, Creeper, Zombie, Enderman, Skeleton) and private/local IPs; the admin form example username is `steve`.
- **Verification at hand-off**: site typecheck + 96 tests + Wrangler dry-run build; mod 37 JUnit tests (CheckService 18, Config 7, KickText 8, Messages 4) + `./gradlew build`; real 1.21.1 client kick-screen captures decoded by jsQR; Playwright check of `/verify` → `/app` showing “Your IP is updated. You can join the server now.”
