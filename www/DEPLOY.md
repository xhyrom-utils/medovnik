# Deploying Medovník

Medovník has two deployable parts:

- **`www/`** — Cloudflare Worker + D1 database + static site, served at **https://medovnik.xhyrom.dev**
- **`mod/`** — Fabric 1.21.1 mod installed on the Minecraft server (optionally also on clients for the fitted QR screen), with the server address **mc.medovnik.xhyrom.dev**

Everything below uses **Bun** (`bun` / `bunx`). Requirements:

- Cloudflare account with `xhyrom.dev` active as a zone
- Discord application (OAuth2)
- [Bun](https://bun.sh) ≥ 1.3.6
- JDK 21 and a running Fabric 1.21.1 server (for the mod)
- DNS access for `xhyrom.dev`

---

## 1. Discord application

1. Create an application at <https://discord.com/developers/applications> (no bot needed).
2. Open **OAuth2** and add the redirect URI:

   ```text
   https://medovnik.xhyrom.dev/auth/callback
   ```

   For local development, also add `http://localhost:8787/auth/callback`.
3. Copy the **Client ID** and **Client Secret**. Only the `identify` scope is used.
4. Copy your own Discord user ID: Discord → **Settings → Advanced → Developer Mode**, then right-click your avatar → **Copy User ID**. This goes into `ADMIN_DISCORD_IDS` (comma-separated for multiple admins).

---

## 2. Create the D1 database

From the repository root:

```bash
cd www
bunx wrangler login
bunx wrangler d1 create medovnik-db
```

Copy the printed `database_id` into `www/wrangler.jsonc` → `d1_databases[0].database_id` (replace the all-zero placeholder).

---

## 3. Configure production variables

Add non-secret variables to `www/wrangler.jsonc` (next to `d1_databases`):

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

- `PUBLIC_URL` must have **no trailing slash** and must match the Discord redirect URI (`https://medovnik.xhyrom.dev/auth/callback`). It also enables the `Secure` cookie flag.
- Keep `assets.run_worker_first` (`["/verify", "/auth/*", "/api/*"]`) in `www/wrangler.jsonc` — without it browser navigations to OAuth and QR verify links hit the static 404 page.
- If you change `IPV4_LOOKUP_URL` to another origin, update `connect-src` in `www/public/_headers` too, otherwise the browser blocks the IPv4 lookup.

---

## 4. Set Worker secrets

From `www/`:

```bash
bunx wrangler secret put DISCORD_CLIENT_SECRET
bunx wrangler secret put SESSION_SECRET     # generate with: openssl rand -hex 32
bunx wrangler secret put PLUGIN_API_KEY     # generate with: openssl rand -hex 24
```

Save the `PLUGIN_API_KEY` value — the mod's `apiKey` must match it. Placeholder values (`replace-with-…`, `REPLACE_WITH_PLUGIN_API_KEY`) are rejected at boot.

---

## 5. Migrate and deploy the site

From `www/` (or use the root scripts `bun run db:migrate:remote`, `bun run test`, `bun run build`, `bun run deploy:www`):

```bash
bun run db:migrate:remote
bun run test
bun run build
bun run deploy
```

`bun run build` is a dry-run bundle; `bun run deploy` publishes the Worker and assets.

Attach the custom domain in the Cloudflare dashboard:

1. **Workers & Pages → medovnik → Settings → Domains & Routes → Add → Custom domain**
2. Enter `medovnik.xhyrom.dev` and wait until the certificate/route is active.

The Worker name in `www/wrangler.jsonc` is `medovnik`, with the D1 binding `DB` (database name `medovnik-db`).

---

## 6. Point the game server DNS

In Cloudflare DNS for `xhyrom.dev`:

- Add an **A** record: `mc` → your Minecraft server's IPv4 address, **DNS only (grey cloud)**. Do not proxy it through Cloudflare's HTTP proxy — that does not pass the Minecraft protocol.
- If your server does not listen on `25565`, add an **SRV** record `_minecraft._tcp.mc` pointing to the actual port, or set `MC_SERVER_PORT` in the site config and show `mc.medovnik.xhyrom.dev:<port>`. With the default port, leave `MC_SERVER_PORT` empty.
- In `server.properties`: leave `server-ip=` empty and `server-port=25565`.

Verify from your PC:

```bash
# should resolve to the server IP, not Cloudflare proxy IPs
dig +short mc.medovnik.xhyrom.dev
```

---

## 7. Build and install Medovnik Auth

From the repository root:

```bash
cd mod
./gradlew build --console=plain
```

Copy the jar to the server's `mods/` directory:

```text
mod/build/libs/medovnik-auth-1.0.0.jar
```

Optional: copy the **same jar** into players' client `mods/` folder for the fitted branded kick screen and QR card. Vanilla clients need nothing — they get the styled verify message, the highlighted `/verify` URL and (by default) a Unicode block QR in the standard kick screen. The client jar does not affect singleplayer/LAN or servers that do not run Medovnik Auth.

Start the server once. It creates `config/medovnik-auth.json` with the production defaults:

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

Set `apiKey` to the same value as `PLUGIN_API_KEY`, then restart:

| Field | Notes |
|---|---|
| `enabled` | Keep `true`; `false` disables all checks (everyone passes). |
| `apiUrl` | `https://medovnik.xhyrom.dev/api/check` (default). |
| `apiKey` | Must equal the Worker secret `PLUGIN_API_KEY`. Placeholder makes the config unusable. |
| `siteUrl` | `https://medovnik.xhyrom.dev` (default). Used in kick messages and the QR. |
| `timeoutMs` | Request timeout in ms, default `3000` (range 100–30000). |
| `failOpen` | Default `false` = fail-closed if the API is unreachable. Set `true` only if you accept letting players in during outages. |
| `qrMode` | `text` (default): Unicode block QR for vanilla clients + fitted QR card if the client jar is installed. `client`: QR only with the client jar. `off`: no QR. |

### Server checklist after installing the mod

- **Remove/disable the old IP-whitelist mod** so the two systems do not fight.
- **Keep the vanilla whitelist enabled**:
  ```properties
  white-list=true
  enforce-whitelist=true
  ```
- Adding someone on the website `/admin` page links their Discord ID ↔ Minecraft Username, but does **not** add them to the vanilla whitelist. Add every player there too.
- With `online-mode=false`, Minecraft usernames can be spoofed by anyone who knows them; the vanilla whitelist plus the IP check are the only protection.

---

## 8. First-run verification

1. `https://medovnik.xhyrom.dev/api/config` returns:
   ```json
   {"serverAddress":"mc.medovnik.xhyrom.dev","serverPort":null,"ipv4LookupUrl":"https://api4.ipify.org?format=json"}
   ```
2. Open **https://medovnik.xhyrom.dev/verify** → Discord login → returns to `/app` and shows “Your IP is updated. You can join the server now.” after the automatic sync.
3. Log in on **https://medovnik.xhyrom.dev/admin** with an admin Discord account, add a player (Minecraft Username + Discord ID; example username `steve`).
4. Have the player sign in, open `/app` (or scan the kick QR), join `mc.medovnik.xhyrom.dev`; confirm the server log shows `ALLOW <nick> from <ip>`.
5. Test denial with a different IP/unlinked username: the kick screen shows the **Medovník** gradient title, “Verify your access to join the server.”, the highlighted `https://medovnik.xhyrom.dev/verify` link and the QR code. Scan it with a phone and confirm it opens the verification flow.
6. Optional API check:
   ```bash
   curl -sS -X POST https://medovnik.xhyrom.dev/api/check \
     -H "Authorization: Bearer <PLUGIN_API_KEY>" \
     -H "Content-Type: application/json" \
     -d '{"mcName":"steve","ip":"85.248.12.34"}'
   ```
   Returns `{"allow":true,"mcName":"steve"}` on a match, or `{"allow":false,"reason":"ip_mismatch","mcName":"steve"}` otherwise.

---

## 9. Player heads and online status

- `GET /api/avatar/<MinecraftUsername>` proxies the 64px skin head from mc-heads.net (`mc-heads.net/avatar/<name>/64`), cached for 24h. If the provider fails or returns a non-image, the endpoint returns 404 and the UI falls back to `www/public/assets/head-default.svg` (a default Minecraft head) — never to a Discord avatar or letter.
- `GET /api/players` requires a Discord session and only answers for players linked to a Minecraft username on the list (or admins): signed-out requests get `401`, other signed-in users get `403`, before any status lookup happens. It returns linked Minecraft usernames, an online flag per player, safe profile fields (`discordUsername`, `discordDisplayName`, `linkedAt`) and the server's online/max counts. No IPs or Discord IDs are exposed. The landing-page roster and the verified-players section on `/status` stay hidden until this request succeeds; clicking a player opens their profile card.
- `GET /api/player-render/<MinecraftUsername>` proxies the 3D skin render from mc-heads.net (`mc-heads.net/body/<name>/right`), cached 24h, for the profile-card dialog.
- Online status comes from `api.mcstatus.io` (Worker-side fetch, cached 60s) for `MC_SERVER_ADDRESS` / `MC_SERVER_PORT`. A player is marked online when their username appears in the server's status player sample (vanilla includes up to 12 online names); the badge also shows server online/offline and the total player count. If the server is offline or the status API fails, everyone shows offline and the player list still renders.
- The Worker needs outbound HTTPS access to `mc-heads.net` and `api.mcstatus.io` (allowed by default on Cloudflare Workers). No extra variables are required.

---

## 10. Mods page and server status

- `/mods` serves `www/public/mods.html` and lists the pack from `www/public/assets/mods.json`, generated from `www/public/downloads/medovnik-1.0.0.mrpack`.
- When you update the modpack archive, replace the file in `www/public/downloads/` and regenerate metadata:
  ```bash
  cd www
  bun run mods:generate                          # uses www/public/downloads/medovnik-1.0.0.mrpack
  # or: bun scripts/generate-mods.mjs path/to/new.mrpack
  ```
  The script reads Modrinth metadata via `api.modrinth.com`, reads `fabric.mod.json` from override jars, extracts override icons into `www/public/assets/mods/`, and updates `downloadUrl` / `downloadName` in `mods.json`. Keep the download filename URL-safe (e.g. `medovnik-1.1.0.mrpack`).
- Modrinth mod icons load from `cdn.modrinth.com`; that host is allowed in the `img-src` CSP in both `www/public/_headers` and `www/src/app.ts`. Custom mods use local icons under `/assets/mods/`.
- `/status` serves `www/public/status.html`: a live server status page (auto-refreshes every 30s, copies the server address, and hosts the badge embed snippets). It reads `GET /api/status` (`{ online, playersOnline, playersMax, version }`, public, cached 30s, no player names) and `GET /api/config`.
- `GET /api/status.svg` is public (no auth), returns a pixel-art SVG badge styled like the Minecraft server list: MiniMOTD line 1 (`Medovník`, gradient `#F3DBA2 → #D79C3E`) and line 2 (`smp · chill`, colours `#E5BB6E`, `#555555`, `#8A8A8A`), plus online/offline state and player count only — no names, IPs, or Discord data. It embeds `Pixelify Sans` (OFL) so the MOTD renders correctly as a standalone image. MOTD lines/colours are defined at the top of `www/src/statusBadge.ts`; update them if the MiniMOTD config changes. Cached for 60 seconds (`Cache-Control: public, max-age=60`); returns HTTP 200 with `OFFLINE` if the server is down, mcstatus fails, or `MC_SERVER_ADDRESS` is empty. Both status endpoints use only `MC_SERVER_ADDRESS`/`MC_SERVER_PORT`, so they keep working even if unrelated auth secrets are missing.
- Embed in Markdown:
  ```markdown
  [![Medovník server status](https://medovnik.xhyrom.dev/api/status.svg)](https://medovnik.xhyrom.dev)
  ```

---

## 11. Updating later

- **Site only:** `cd www && bun run test && bun run deploy`
- **Mod only:** `cd mod && ./gradlew build`, replace `mods/medovnik-auth-1.0.0.jar`, restart server
- **Modpack:** replace the `.mrpack` in `www/public/downloads/` and run `bun run --cwd www mods:generate`; commit the new archive and generated `mods.json`/icons
- **Schema changes:** add a migration under `www/migrations/` and run `bun run db:migrate:remote` from `www/`
- **Local development:** `cp www/.dev.vars.example www/.dev.vars`, fill in values, then from the repo root `bun run db:migrate:local` and `bun run dev` → <http://localhost:8787>

Never commit `www/.dev.vars`; production secrets belong only in Wrangler secrets.
