# Medovník IP Access Implementation Plan

> **Post-implementation update:** the Fabric mod was later renamed to **Medovnik Auth** (mod id `medovnik_auth`, package `dev.xhyrom.medovnik.auth`, config `config/medovnik-auth.json`, mixin config `medovnik-auth.mixins.json`, jar `medovnik-auth-1.0.0.jar`) and its Gradle build was converted from Groovy to Kotlin DSL (`build.gradle.kts`, `settings.gradle.kts`). References to `medovnik-ipguard`, `sk.medovnik.ipguard`, and `MedovnikIpGuard` below describe the original plan names; see `README.md` for current names. The product UI and messages were later localized to English.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Postaviť web Medovník (Cloudflare Worker + D1 + statický pixel-art frontend) a Fabric 1.21.1 mod, ktorý pri logine overí IP hráča voči Workeru, takže kamaráti si po zmene IP aktualizujú vstup sami Discord loginom.

**Architecture:** Cloudflare Worker (Hono, TypeScript) obsluhuje Discord OAuth, session cookie, D1 tabuľku `players`, admin API a `POST /api/check` pre server. Statické stránky `/`, `/app`, `/admin` sú na Workers Assets a volajú JSON API. Server-side Fabric mod (mixin pred odoslaním login success) volá `/api/check` s Bearer kľúčom a pri zamietnutí hráča odpojí slovenskou hláškou.

**Tech Stack:** Cloudflare Workers, D1, Hono 4, TypeScript 5.9, Vitest 4 + `@cloudflare/vitest-pool-workers`, Wrangler 4, vanilla ES modules + ručne písané CSS, Fabric Loom (Yarn `1.21.1+build.3`), Java 21, JUnit 5.

**Spec:** `docs/superpowers/specs/2026-12-25-medovnik-design.md` (schválené 2026-12-25; jediná zmena oproti mockupu: podnadpis hero sekcie znie „Súkromný Minecraft server našej partie. Keď sa ti zmení IP, už nemusíš písať adminovi — Medovník si ju zapamätá.“)

## Global Constraints

- Git: pracovať na vetve `feat/medovnik-ip-access`, nikdy necommitovať na `main`. Conventional Commits, anglicky, jeden logický celok na commit. Repo zatiaľ neexistuje — Task 1 ho inicializuje (`git init -b main`, hneď `git switch -c feat/medovnik-ip-access`, prvý commit až na vetve).
- Minecraft: **1.21.1, Fabric**, Java 21, Yarn `1.21.1+build.3`, Fabric Loader `0.20.1` (v `fabric.mod.json` stačí `>=0.16.0`). Mod je **server-side only**, bez Fabric API, bez klientskych zmien.
- Web: Cloudflare Worker + D1 binding `DB` + Workers Assets z `site/public`; Hono 4; TypeScript strict; žiadny frontend framework ani build krok pre frontend (statické HTML/CSS/ES moduly).
- Fonty self-hosted (`Pixelify Sans`, `Bricolage Grotesque`), žiadne externé CDN skripty/štýly; pixel art je vlastný, generovaný `site/scripts/generate-art.mjs` do `public/assets/art/*.svg`. Žiadne inline `<script>`, inline `style=""` ani `on*` atribúty (CSP `script-src 'self'; style-src 'self'`). Dáta z API sa do DOM vkladajú iba cez `textContent` alebo DOM helper, nikdy neinterpolované do `innerHTML`.
- UI kópia po slovensky, tykanie. Tlačidlo a výsledok zdieľajú výraz: „Aktualizovať IP“ → „IP aktualizovaná“; „Skopírovať adresu“ → „Adresa skopírovaná“.
- Bezpečnosť: session cookie `medovnik_session` (formát `v1.<base64url payload>.<base64url HMAC-SHA256>`, 30 dní, HttpOnly, SameSite=Lax, Secure keď `PUBLIC_URL` začína `https://`); OAuth state cookie `medovnik_oauth_state` (Path `/auth`, 10 minút); `/api/check` iba s `Authorization: Bearer <PLUGIN_API_KEY>`; mutujúce cookie API vyžadujú `Content-Type: application/json` a `Origin` rovný originu requestu (ak je hlavička prítomná); žiadne CORS hlavičky; tajomstvá sa nikdy necommitujú ani nelogujú.
- Session TTL: `2592000` sekúnd. Discord endpointy: token `https://discord.com/api/oauth2/token`, user `https://discord.com/api/v10/users/@me`, authorize `https://discord.com/oauth2/authorize`, scope `identify`.
- API chybový tvar: `{ "error": "<kod>", "message": "<slovenská hláška>" }`. Presné kódy a hlášky:
  - `invalid_mc_name` — „Minecraft nick musí mať 3–16 znakov (písmená, číslice, podčiarkovník).“
  - `invalid_discord_id` — „Discord ID je číslo účtu (17–20 číslic), nie meno s @.“
  - `invalid_ip` — „IP adresa nemá správny tvar. Príklad: 85.248.12.34.“
  - `nick_taken` — „Tento Minecraft nick už je prepojený s iným účtom.“
  - `discord_taken` — „Tento Discord účet už je prepojený s nickom {mcName}.“
  - `not_found` — „Tento hráč už v zozname nie je.“
  - `unauthorized` — „Prihlás sa Discordom.“
  - `not_linked` — „Tento Discord zatiaľ nie je prepojený s Minecraft nickom.“
  - `forbidden` — „Táto stránka je len pre admina.“ (na admin API; CSRF kontrola vracia tiež `forbidden` s hláškou „Požiadavka bola zamietnutá.“)
  - `unsupported_media_type` — „Neplatný formát požiadavky.“
  - `invalid_request` — „Požiadavka nemá správny tvar.“
  - `server_error` — „Niečo sa pokazilo. Skús to znova.“ (config chyba: „Server nie je správne nakonfigurovaný. Ozvi sa adminovi.“)
- Vars: `PUBLIC_URL` (bez trailing slash), `DISCORD_CLIENT_ID`, `ADMIN_DISCORD_IDS` (čiarkou oddelené), `MC_SERVER_ADDRESS` (voliteľné), `MC_SERVER_PORT` (voliteľné; `null` ak nevyplnené alebo `25565`), `IPV4_LOOKUP_URL` (default `https://api4.ipify.org?format=json`). Secrets: `DISCORD_CLIENT_SECRET`, `SESSION_SECRET` (min. 32 znakov), `PLUGIN_API_KEY` (min. 16 znakov).
- Design tokeny a vizuál: prevziať zo schváleného mockupu (paleta `--dough-950 #1d0f0a`, `--dough-900 #2a160e`, `--dough-800 #3c2015`, `--crust-700 #6a3418`, `--honey-500 #e89a2e`, `--honey-300 #ffc85c`, `--icing-50 #fff6e6`, `--icing-200 #f0ddc0`, `--poppy-500 #c93b47`, `--mint-400 #8fd3b0`, `--sky-400 #9dd4ef`; fonty `Pixelify Sans` na display a `Bricolage Grotesque` na text; 3-krokový receptový list, tmavý hero s pixel srdcom a včielkou, icing profil s „vstupenkou“, tmavý admin so svetlým formulárom). Referenčné mockupy sú v `/tmp/opencode/medovnik-mockup/` (CSS, art generátory, screenshoty) — skopírovať/upraviť ich, nie odkazovať z produktu.

## Review Focus

Tieto vstupy/poruchy nie sú v teste každého tasku samozrejmé — každý riadok má test v uvedenom tasku:

- Dual-stack a spoofovanie IP: Worker vidí IPv6, telo nesie IPv4; Worker vidí IPv4, telo nesie inú IPv4 (musí sa ignorovať); ipify zlyhá a predchádzajúca IPv4 sa nesmie zmazať. → Task 2 (`/api/ip` testy).
- Zlý vstup na `/api/check`: chýbajúci/nesprávny Bearer kľúč, neplatný JSON alebo IP, nick s inou veľkosťou písmen, IPv4-mapped IPv6 adresa, IPv6 v rovnakom/inom `/64`. → Task 3 (`check.test.ts`).
- Poškodená/expirovaná session cookie a nesúhlasný OAuth state nesmú spôsobiť 500 ani prihlásenie. → Task 1 (session testy) a Task 2 (OAuth testy).
- Hranica oprávnení a CSRF: prihlásený ne-admin alebo neprepojený používateľ na admin API / `/api/ip`; cross-origin POST s platnou cookie. → Task 2 a Task 3.
- Výpadok API v mode: timeout, 401, 500, neplatný JSON → fail-closed default, `failOpen: true` prepustí, API kľúč sa nikdy neobjaví v hláške ani logu. → Task 6 (`CheckServiceTest`).

---

### Task 1: Scaffold repa, Worker kostra, IP/validácia/session a test harness

**Files:**
- Create: `.gitignore`, `site/package.json`, `site/tsconfig.json`, `site/wrangler.jsonc`, `site/.dev.vars.example`, `site/vitest.config.ts`, `site/migrations/0001_init.sql`
- Create: `site/src/env.ts`, `site/src/ip.ts`, `site/src/validation.ts`, `site/src/session.ts`, `site/src/deps.ts`, `site/src/app.ts`, `site/src/index.ts`
- Create: `site/test/apply-migrations.ts`, `site/test/env.d.ts`, `site/test/helpers.ts`, `site/test/ip.test.ts`, `site/test/validation.test.ts`, `site/test/session.test.ts`, `site/test/config.test.ts`

**Interfaces:**
- Produces (`src/env.ts`): `Env`, `AppConfig`, `PublicConfig`, `ConfigError`, `readConfig(env: Env): AppConfig`, `publicConfigFromEnv(env: Env): PublicConfig`, `publicConfig(cfg: AppConfig): PublicConfig`.
- Produces (`src/ip.ts`): `type NormalizedIp = { kind: "ipv4" | "ipv6"; value: string }`; `normalizeIp(input: unknown): NormalizedIp | null`; `normalizeIpv4(input: unknown): string | null`; `normalizeIpv6(input: unknown): string | null`; `ipv6Prefix64(ipv6: string): string`; `ipMatches(stored: { ipv4: string | null; ipv6: string | null }, connecting: string): boolean`.
- Produces (`src/validation.ts`): `normalizeMcName(input: unknown): string | null`; `normalizeDiscordId(input: unknown): string | null`.
- Produces (`src/session.ts`): `SESSION_COOKIE`, `SESSION_TTL_SECONDS = 2592000`, `SessionUser { uid; uname; name; avatar: string | null; iat; exp }`, `signSession(user: Omit<SessionUser,"iat"|"exp">, secret: string, nowSeconds: number, ttlSeconds?: number): Promise<string>`, `verifySession(token: string | undefined, secret: string, nowSeconds: number): Promise<SessionUser | null>`, `constantTimeEqual(a: string, b: string): Promise<boolean>`.
- Produces (`src/deps.ts`): `AppDeps { now: () => number; fetch: typeof fetch }`, `resolveDeps(deps?: Partial<AppDeps>): AppDeps`.
- Produces (`src/app.ts`): `createApp(deps?: Partial<AppDeps>): Hono<{ Bindings: Env }>`; `src/index.ts` default export `createApp()`.
- Test bindings (miniflare): `PUBLIC_URL=http://localhost:8787`, `DISCORD_CLIENT_ID=123456789012345678`, `DISCORD_CLIENT_SECRET=test-discord-secret`, `SESSION_SECRET=test-session-secret-0123456789abcdef`, `PLUGIN_API_KEY=test-plugin-api-key-0123456789`, `ADMIN_DISCORD_IDS=100000000000000001`, `MC_SERVER_ADDRESS=mc.example.test`, `IPV4_LOOKUP_URL=https://api4.ipify.org?format=json`.

- [ ] **Step 1: Inicializovať git a vytvoriť kostru `site/`**

```bash
cd /home/hyro/Workspace/medovnik
git init -b main && git switch -c feat/medovnik-ip-access
mkdir -p site/src site/test site/migrations site/public
```

`.gitignore` (root): `node_modules/`, `site/node_modules/`, `site/.dev.vars`, `site/.wrangler/`, `site/dist/`, `mod/.gradle/`, `mod/build/`, `mod/run/`, `*.log`, `.DS_Store`, `!mod/gradle/wrapper/gradle-wrapper.jar`. `wrangler.jsonc`: `name: "medovnik"`, `main: "src/index.ts"`, `compatibility_date: "2026-08-01"`, assets `{ directory: "./public", binding: "ASSETS", html_handling: "auto-trailing-slash", not_found_handling: "404-page" }`, D1 `{ binding: "DB", database_name: "medovnik-db", database_id: "00000000-0000-0000-0000-000000000000", migrations_dir: "migrations" }`, observability enabled. `package.json` deps: `hono@^4.13.28`; devDeps: `@cloudflare/vitest-pool-workers@0.23.0`, `@cloudflare/workers-types` (latest), `typescript@5.9.3`, `vitest@4.1.2`, `wrangler@4.177.0`; scripts: `dev`, `deploy`, `build` (`wrangler deploy --dry-run --outdir dist`), `typecheck` (`tsc --noEmit`), `test` (`vitest run`), `test:watch`, `db:migrate:local` (`wrangler d1 migrations apply medovnik-db --local`), `db:migrate:remote`, `art`, `dev:session`. `tsconfig.json`: target ES2022, module ESNext, moduleResolution Bundler, strict, noEmit, skipLibCheck, types `["@cloudflare/workers-types"]`, include `src`, `test`, `vitest.config.ts`. `npm install`.

`migrations/0001_init.sql`:

```sql
CREATE TABLE players (
  mc_name              TEXT PRIMARY KEY COLLATE NOCASE,
  discord_id           TEXT NOT NULL UNIQUE,
  discord_username     TEXT,
  discord_display_name TEXT,
  discord_avatar       TEXT,
  ipv4                 TEXT,
  ipv6                 TEXT,
  ip_updated_at        TEXT,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  last_login_at        TEXT
);
CREATE INDEX idx_players_discord_id ON players(discord_id);
```

`vitest.config.ts`: `defineWorkersConfig(async () => { const migrations = await readD1Migrations(path.join(__dirname, "migrations")); return { test: { setupFiles: ["./test/apply-migrations.ts"], poolOptions: { workers: { wrangler: { configPath: "./wrangler.jsonc" }, miniflare: { bindings: { TEST_MIGRATIONS: migrations, ...test vars above } } } } } }; })`. `test/apply-migrations.ts`: `import { applyD1Migrations, env } from "cloudflare:test"; await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);`. `test/env.d.ts`: deklarovať `ProvidedEnv extends Env { TEST_MIGRATIONS: D1Migration[] }`.

- [ ] **Step 2: Napísať failing unit testy pre IP, validáciu a session**

`test/ip.test.ts` (asercie):

```ts
expect(normalizeIpv4("85.248.12.34")).toBe("85.248.12.34");
expect(normalizeIpv4(" 85.248.12.34 ")).toBe("85.248.12.34");
expect(normalizeIpv4("085.248.12.34")).toBeNull();
expect(normalizeIpv4("256.1.1.1")).toBeNull();
expect(normalizeIpv4("1.2.3")).toBeNull();
expect(normalizeIp("::ffff:85.248.12.34")).toEqual({ kind: "ipv4", value: "85.248.12.34" });
expect(normalizeIpv6("2A02:0DB8:0000:0000:0000:0000:0000:0001")).toBe("2a02:db8::1");
expect(normalizeIpv6("2001:db8:0:0:1:0:0:1")).toBe("2001:db8::1:0:0:1");
expect(normalizeIpv6("fe80::1%eth0")).toBe("fe80::1");
expect(normalizeIpv6("1::2::3")).toBeNull();
expect(normalizeIpv6("1:2:3:4:5:6:7")).toBeNull();
expect(ipv6Prefix64("2001:db8:1:2:aaaa::1")).toBe("2001:db8:1:2::");
expect(ipMatches({ ipv4: "85.248.12.34", ipv6: null }, "::ffff:85.248.12.34")).toBe(true);
expect(ipMatches({ ipv4: "85.248.12.34", ipv6: null }, "85.248.12.35")).toBe(false);
expect(ipMatches({ ipv4: null, ipv6: "2001:db8:1:2::10" }, "2001:db8:1:2:ffff::99")).toBe(true);
expect(ipMatches({ ipv4: null, ipv6: "2001:db8:1:2::10" }, "2001:db8:1:3::10")).toBe(false);
```

`test/validation.test.ts`: `normalizeMcName("Samo_Nozky") === "Samo_Nozky"`, `normalizeMcName("  Kubo  ") === "Kubo"`; `null` pre `"ab"`, `"bad-name"`, `"abcdefghijklmnopq"` (17 znakov), `42`; `normalizeDiscordId("284917305612345678")` platné, `null` pre 16 číslic, 21 číslic, `"@samo"`, `"123 abc"`.

`test/session.test.ts`: round-trip `signSession({uid:"100000000000000001",uname:"samo",name:"Samo",avatar:null}, SECRET, 1_800_000_000)` → `verifySession(token, SECRET, 1_800_000_100)` vráti rovnaké polia + `iat/exp` (`exp = iat + 2592000`); zmenený znak v tokene → `null`; `verifySession(token, SECRET, iat + 2592000)` → `null`; iný secret → `null`; `"nonsense"` → `null`; `constantTimeEqual("abc","abc") === true`, `constantTimeEqual("abc","abd") === false`.

`test/config.test.ts`: `app.request("http://localhost:8787/api/config", {}, env)` → 200, JSON presne `{ serverAddress: "mc.example.test", serverPort: null, ipv4LookupUrl: "https://api4.ipify.org?format=json" }`; `readConfig(env with SESSION_SECRET:"short")` hodí `ConfigError`; `MC_SERVER_PORT:"25565"` → `publicConfig(...).serverPort === null`, `"25566"` → `25566`.

- [ ] **Step 3: Spustiť testy, overiť pád**

Run: `cd site && npm test` — Expected: FAIL (moduly neexistujú).

- [ ] **Step 4: Implementovať `env.ts`, `ip.ts`, `validation.ts`, `session.ts`, `deps.ts`, `app.ts`, `index.ts`**

`ip.ts` algoritmy: IPv4 striktne 4 oktety `0–255`, bez leading zeros, trim; IPv6 parsovať cez `::` (max raz), hextety 1–4 hex znaky, voliteľná vložená IPv4 v posledných 32 bitoch, odstrániť zónu `%…`, odstrániť obalové `[...]`; kanonický výstup = lowercase, bez leading zeros, najdlhší beh núl (dĺžka ≥ 2, prvý pri zhode) → `::`. `::ffff:a.b.c.d` (aj plný tvar `0:0:0:0:0:ffff:a.b.c.d`) vrátiť ako IPv4. `ipv6Prefix64` = prvé 4 hextety + `"::"`. `ipMatches` normalizuje connecting IP; IPv4 porovnáva presne s `stored.ipv4`; IPv6 porovnáva `/64` prefix so `stored.ipv6` (null nikdy nesedí).

`session.ts`: `signSession` vytvorí `v1.<base64url(JSON)>` a HMAC-SHA256 cez WebCrypto kľúč z `secret` (importKey HMAC, hash SHA-256) nad `v1.<payload>`; `verifySession` overí formát, podpis konštantne, JSON tvar (`uid`/`uname`/`name` string, `avatar` string|null, `iat`/`exp` number), `exp > nowSeconds`; inak `null` (nikdy nehádže). `constantTimeEqual` = SHA-256 oboch reťazcov + XOR akumulácia bajtov.

`env.ts`: `readConfig` vyžaduje `PUBLIC_URL`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `SESSION_SECRET` (≥32), `PLUGIN_API_KEY` (≥16); `adminIds` = split `ADMIN_DISCORD_IDS` podľa `,`, trim, neprázdne; `mcServerAddress` = trim alebo null; `mcServerPort` = číslo 1–65535 iba ak je zadané a ≠ 25565, inak null (neplatné → `ConfigError`); `ipv4LookupUrl` default. Chýbajúca hodnota → `throw new ConfigError("…")` (správa neobsahuje hodnoty tajomstiev). `publicConfigFromEnv` nikdy nehádže a používa iba ne-tajné polia.

`app.ts`: `const app = new Hono<{ Bindings: Env }>();` middleware na `/api/*` nastaví `Cache-Control: no-store`; `GET /api/config` vráti `publicConfigFromEnv(c.env)`; `app.onError` mapuje `ConfigError` na 500 `server_error` s config hláškou a ostatné na 500 `server_error` (logovať iba `err.message`, nie celý objekt s env); `app.notFound` pre `/api/*` a `/auth/*` vráti JSON 404 `{error:"not_found", message:"…"}`. Export `createApp(deps: Partial<AppDeps> = {})`, `src/index.ts`: `export default createApp();`.

- [ ] **Step 5: Spustiť testy a typecheck**

Run: `cd site && npm test && npm run typecheck` — Expected: PASS (všetky testy zelené, 0 TS chýb).

- [ ] **Step 6: Commit**

```bash
git add .gitignore site docs
git commit -m "feat(site): scaffold worker and core request utilities"
```

---

### Task 2: Discord OAuth, D1 úložisko, `/api/me` a `/api/ip`

**Files:**
- Create: `site/src/db.ts`, `site/src/auth.ts`, `site/src/http.ts`, `site/src/routes/auth.ts`, `site/src/routes/account.ts`
- Modify: `site/src/app.ts`
- Create: `site/test/oauth.test.ts`, `site/test/account.test.ts`

**Interfaces:**
- Consumes: `Env`, `AppConfig`, `readConfig`, `publicConfig`, `normalizeIp`, `normalizeIpv4`, `ipMatches`, `normalizeMcName`, `normalizeDiscordId`, session funkcie, `AppDeps`.
- Produces (`src/db.ts`): `PlayerRow` (stĺpce tabuľky), `PlayerDto { mcName; discordId; discordUsername; discordDisplayName; discordAvatarUrl; ipv4; ipv6; ipUpdatedAt; createdAt; updatedAt; lastLoginAt }`, `toPlayerDto(row: PlayerRow): PlayerDto`, `getPlayerByDiscordId(db, discordId): Promise<PlayerRow | null>`, `getPlayerByMcName(db, mcName): Promise<PlayerRow | null>`, `listPlayers(db): Promise<PlayerRow[]>`, `createPlayer(db, input: { mcName; discordId; ipv4: string | null; now: string }): Promise<PlayerRow>`, `updatePlayerIpState(db, mcName, state: { ipv4: string | null; ipv6: string | null; ipUpdatedAt: string | null }, now: string): Promise<PlayerRow | null>`, `setPlayerIpv4(db, mcName, ipv4: string | null, now: string): Promise<PlayerRow | null>`, `deletePlayer(db, mcName): Promise<boolean>`, `touchLogin(db, discordId, user: DiscordUser, now: string): Promise<void>`.
- Produces (`src/auth.ts`): `DiscordUser { id; username; displayName; avatarUrl: string | null }`, `type NextPath = "/app" | "/admin"`, `OAUTH_STATE_COOKIE = "medovnik_oauth_state"`, `safeNext(input: unknown): NextPath`, `encodeOAuthState(state: string, next: NextPath): string`, `decodeOAuthState(value: string | undefined): { state: string; next: NextPath } | null`, `buildAuthorizeUrl(cfg: AppConfig, state: string): string`, `exchangeCodeAndFetchUser(cfg: AppConfig, code: string, fetchImpl: typeof fetch): Promise<DiscordUser>`.
- Produces (`src/http.ts`): `requireJsonMutation(c: Context<{ Bindings: Env }>): Response | null` (415 ak `Content-Type` nezačína `application/json`; 403 `forbidden` „Požiadavka bola zamietnutá.“ ak je `Origin` prítomný a ≠ `new URL(c.req.url).origin`), `readJsonObject(c): Promise<Record<string, unknown> | null>`, `currentUser(c: Context<{ Bindings: Env }>, cfg: AppConfig): Promise<SessionUser | null>` (getCookie + verifySession s `Math.floor(now/1000)`; neplatná cookie → null).
- Routes: `GET /auth/login`, `GET /auth/callback`, `POST /auth/logout`, `GET /api/me`, `POST /api/ip`.

- [ ] **Step 1: Napísať failing integration testy**

`test/helpers.ts`: `BASE = "http://localhost:8787"`, `ADMIN_ID = "100000000000000001"`, `FRIEND_ID = "200000000000000002"`, `OTHER_ID = "300000000000000003"`; `makeApp(deps?)` = `createApp(deps)`; `cookieFor(env, userId, overrides?)` podpíše session s `env.SESSION_SECRET` a aktuálnym časom a vráti `medovnik_session=<token>`; `allSetCookies(res): string[]` (použiť `res.headers.getSetCookie?.()`, fallback na `get("set-cookie")` rozdelené po `, (?=medovnik_)`); `cookieValue(res, name): string | undefined`; `mockDiscordFetch(user: DiscordUser)` vráti `vi.fn(async (input) => …)` odpovedajúci 200 JSON na URL obsahujúcu `/oauth2/token` a `/users/@me`; `resetPlayers(db)` = `DELETE FROM players`.

`test/oauth.test.ts` (asercie):
- login: `GET /auth/login?next=/admin` → 302, `Location` začína `https://discord.com/oauth2/authorize?`, obsahuje `client_id=123456789012345678`, `scope=identify`, `redirect_uri=http%3A%2F%2Flocalhost%3A8787%2Fauth%2Fcallback`, `state=`; `Set-Cookie` obsahuje `medovnik_oauth_state=` a `HttpOnly`; `next=https://evil.example` → state cookie po dekódovaní má `next === "/app"`.
- callback: z login odpovede získať `state` z Location a cookie; `GET /auth/callback?code=abc&state=<state>` s `Cookie: medovnik_oauth_state=<cookie>` a mock fetch → 302 `Location: /admin`; `Set-Cookie` obsahuje `medovnik_session=v1.` a `medovnik_oauth_state=;` (vymazané); následné `GET /api/me` s touto session → `authenticated: true`, `user.id === "200000000000000002"`, `user.avatarUrl` podľa avatara.
- callback so zlým state → 302 `Location: /app?auth_error=1`, žiadna `medovnik_session`.
- callback s `?error=access_denied` → 302 `/app?auth_error=1`.
- ak je hráč v DB pred callbackom, callback nastaví `last_login_at`, `discord_username`, `discord_display_name`, `discord_avatar`.

`test/account.test.ts` (asercie; použijeme seed pomocou `createPlayer`):
- `/api/me` bez cookie → `{authenticated:false, isAdmin:false, linked:null, config:{…}}`; s `cookieFor(env, FRIEND_ID)` a žiadnym riadkom → `authenticated:true`, `linked:null`, `isAdmin:false`; s admin cookie → `isAdmin:true`; s friend cookie a riadkom → `linked: { mcName:"Samo_Nozky", ipv4, ipv6, ipUpdatedAt, linkedAt }`.
- `/api/ip` s friend cookie a `CF-Connecting-IP: 85.248.12.34`, telo `{ipv4:"1.2.3.4"}` → 200 `{ipv4:"85.248.12.34", ipv6:null, ipUpdatedAt:<iso>}`; v DB je `85.248.12.34` (telo ignorované).
- `CF-Connecting-IP: 2001:db8:1:2::10`, telo `{ipv4:"85.248.12.34"}` → 200 `{ipv4:"85.248.12.34", ipv6:"2001:db8:1:2::10"}`, `warning` neprítomné.
- bez `CF-Connecting-IP`, telo `{ipv4:"85.248.12.34"}` → uloží `85.248.12.34`.
- `CF-Connecting-IP: 2001:db8::10`, telo `{}` bez existujúcej IPv4 → 200 `{ipv4:null, ipv6:"2001:db8::10", warning:"ipv4_unknown"}`.
- po uložení `85.248.12.34` ďalší request s `CF-Connecting-IP: 2001:db8::99`, telo `{}` → 200 `{ipv4:"85.248.12.34", ipv6:"2001:db8::99", warning:"ipv4_unknown"}`; pôvodná IPv4 zostala.
- telo `{ipv4:"999.1.1.1"}` → 400 `invalid_ip`; bez cookie → 401 `unauthorized`; prihlásený bez riadku → 403 `not_linked`.
- `Content-Type: text/plain` → 415 `unsupported_media_type`; `Origin: https://evil.example` s JSONom → 403 `forbidden` a IP sa nezmení.
- `POST /auth/logout` s JSONom a cookie → 200 `{ok:true}`, `Set-Cookie` maže session; cross-origin logout → 403.

- [ ] **Step 2: Spustiť testy, overiť pád**

Run: `cd site && npm test -- test/oauth.test.ts test/account.test.ts` — Expected: FAIL (chýbajú routes).

- [ ] **Step 3: Implementovať `db.ts`, `auth.ts`, `http.ts`, routes a namontovať ich v `app.ts`**

Detaily:
- `db.ts`: parameterizované D1 dotazy; `createPlayer` vkladá `created_at = now`, `updated_at = now`, `ip_updated_at = ipv4 ? now : null`; `updatePlayerIpState` nastaví `ipv4`, `ipv6`, `ip_updated_at`, `updated_at = now`; `setPlayerIpv4` najprv načíta riadok, `ipUpdatedAt = ipv4 ? now : (row.ipv6 ? row.ip_updated_at : null)`, potom update; `touchLogin` nastaví snapshot + `last_login_at = now` podľa `discord_id`; `listPlayers` `ORDER BY mc_name COLLATE NOCASE ASC`; `toPlayerDto` mapuje snake_case → camelCase a avatar URL `https://cdn.discordapp.com/avatars/${discord_id}/${discord_avatar}.png?size=128` alebo null.
- `auth.ts`: `buildAuthorizeUrl` = `https://discord.com/oauth2/authorize` s query `client_id`, `response_type=code`, `redirect_uri=${publicUrl}/auth/callback`, `scope=identify`, `state`; `encodeOAuthState` = base64url(JSON `{state,next}`); `exchangeCodeAndFetchUser` posiela `application/x-www-form-urlencoded` (`client_id`, `client_secret`, `grant_type=authorization_code`, `code`, `redirect_uri`) a potom GET `/users/@me` s `Authorization: Bearer`; `DiscordUser.id` validovať `normalizeDiscordId`, inak throw; `displayName = global_name || username`; `avatarUrl` podľa avatara.
- `routes/auth.ts`: login číta `next`, vygeneruje state (32 náhodných bajtov hex), `setCookie` state (HttpOnly, SameSite Lax, Path `/auth`, maxAge 600, secure podľa `publicUrl`), 302 na Discord. Callback: `getCookie` state cookie, `decodeOAuthState`, porovnaj `state` cez `constantTimeEqual`; pri chybe/nezhode/`error` parametri/zlom kóde → `deleteCookie` state (Path `/auth`) a 302 `/app?auth_error=1`; pri úspechu `exchangeCodeAndFetchUser`, `touchLogin` (ak riadok existuje), `signSession`, set session cookie (Path `/`, maxAge 2592000, HttpOnly, Lax, secure), delete state cookie, 302 na `next`. Nikdy neloguj token ani kód. Logout: `requireJsonMutation`, `deleteCookie` session (Path `/`), `{ok:true}`.
- `routes/account.ts`: `/api/me` presne podľa kontraktu (config = `publicConfig(cfg)`); `/api/ip` podľa rozhodovacieho stromu: `observed = normalizeIp(CF-Connecting-IP)`; `claimed`: ak `ipv4` v tele chýba/undefined/null/"" → null, inak `normalizeIpv4` (neplatné → 400 `invalid_ip`); `newV4 = observed?.kind === "ipv4" ? observed.value : claimed`; `newV6 = observed?.kind === "ipv6" ? observed.value : null`; `nextV4 = newV4 ?? row.ipv4`; `nextV6 = newV6 ?? row.ipv6`; `changed = newV4 !== null || newV6 !== null`; `updatedAt = changed ? new Date(now()).toISOString() : row.ip_updated_at`; ak `changed` → `updatePlayerIpState(db, row.mc_name, { ipv4: nextV4, ipv6: nextV6, ipUpdatedAt: updatedAt }, isoNow)`; odpoveď `{ ipv4: nextV4, ipv6: nextV6, ipUpdatedAt: updatedAt, ...(newV4 ? {} : { warning: "ipv4_unknown" }) }`. Chýbajúca session → 401; žiadny riadok → 403 `not_linked`. `row.mc_name` je zhodný s uloženým nickom (case-insensitive update funguje cez COLLATE NOCASE).
- Všetky routes registruj v `app.ts` s `deps` (now/fetch).

- [ ] **Step 4: Spustiť testy a typecheck**

Run: `cd site && npm test && npm run typecheck` — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add site
git commit -m "feat(site): add discord oauth and ip syncing"
```

---

### Task 3: Admin API, `/api/check` a matica oprávnení

**Files:**
- Create: `site/src/routes/admin.ts`, `site/src/routes/check.ts`
- Modify: `site/src/app.ts`
- Create: `site/test/admin.test.ts`, `site/test/check.test.ts`

**Interfaces:**
- Consumes: `db.ts`, session/http helpers, `normalizeIp`, `normalizeIpv4`, `ipMatches`, `normalizeMcName`, `normalizeDiscordId`, `constantTimeEqual`.
- Produces routes: `GET/POST /api/admin/players`, `PATCH/DELETE /api/admin/players/:mcName`, `POST /api/check`.

- [ ] **Step 1: Napísať failing testy**

`test/admin.test.ts`:
- bez cookie `GET /api/admin/players` → 401 `unauthorized`; friend cookie (neadmin) → 403 `forbidden`; admin cookie → 200 `{players:[]}`.
- admin `POST /api/admin/players` s `{mcName:"Samo_Nozky", discordId:"284917305612345678"}` → 201, `player` má `mcName`, `discordId`, `ipv4:null`, `ipv6:null`, `ipUpdatedAt:null`, `createdAt` ISO; `GET` vráti 1 hráča.
- s `{mcName:"Kubo", discordId:"471829305612345678", ipv4:"78.98.45.201"}` → 201 a `ipv4:"78.98.45.201"`, `ipUpdatedAt` nie null.
- duplicita: `{mcName:"samo_nozky", discordId:"592038305612345678"}` → 409 `nick_taken`; `{mcName:"Druhy", discordId:"284917305612345678"}` → 409 `discord_taken` s hláškou obsahujúcou `Samo_Nozky`.
- validácia: zlý nick → 400 `invalid_mc_name`; `discordId:"@samo"` → 400 `invalid_discord_id`; `ipv4:"1.2.3"` → 400 `invalid_ip`.
- `PATCH /api/admin/players/Samo_Nozky` s `{ipv4:"85.248.12.34"}` → 200, `ipv4` zmenená, `ipUpdatedAt` ne null; s `{ipv4:null}` → 200, `ipv4:null`; s `{ipv4:"nope"}` → 400 `invalid_ip`; neznámy nick → 404 `not_found`.
- `DELETE /api/admin/players/Samo_Nozky` → 200 `{ok:true}`, `GET` už neobsahuje; druhý DELETE → 404.
- CSRF: admin cookie + `POST` s `Origin: https://evil.example` a JSONom → 403 `forbidden`, počet hráčov bez zmeny; `Content-Type: text/plain` → 415.
- všetky admin odpovede majú `Cache-Control: no-store`.

`test/check.test.ts` (seed: Samo_Nozky / ipv4 85.248.12.34; IPv6Only / ipv6 2001:db8:1:2::10; NoIp bez IP):
- bez `Authorization` → 401; `Bearer wrong` → 401; správny `Bearer test-plugin-api-key-0123456789` + `{mcName:"Samo_Nozky", ip:"85.248.12.34"}` → 200 `{allow:true, mcName:"Samo_Nozky"}`.
- `{mcName:"samo_nozky", ip:"::ffff:85.248.12.34"}` → 200 `{allow:true, mcName:"Samo_Nozky"}`.
- iná IP → `{allow:false, reason:"ip_mismatch", mcName:"Samo_Nozky"}`; neznámy nick → `{allow:false, reason:"not_linked"}`; NoIp → `{allow:false, reason:"no_ip", mcName:"NoIp"}`.
- IPv6Only s `ip:"2001:db8:1:2:ffff::5"` → allow true; s `ip:"2001:db8:1:3::10"` → `ip_mismatch`.
- neplatný JSON → 400 `invalid_request`; `{mcName:"bad-name", ip:"1.2.3.4"}` → 400 `invalid_request`; `{mcName:"Samo_Nozky", ip:"999.1.1.1"}` → 400 `invalid_request`; `Cache-Control: no-store`.
- platný kľúč, ale neexistujúca session cookie / cudzí Origin hlavičky nemajú vplyv (endpoint je bez cookie).

- [ ] **Step 2: Spustiť testy, overiť pád**

Run: `cd site && npm test -- test/admin.test.ts test/check.test.ts` — Expected: FAIL.

- [ ] **Step 3: Implementovať `routes/admin.ts` a `routes/check.ts`**

Admin: `requireAdmin(c, cfg)` vráti `{ user }` alebo Response (401/403); mutujúce metódy najprv `requireJsonMutation`. Create: `readJsonObject` → null = 400 `invalid_request`; validácia polí; `ipv4` empty/undefined/null → null, inak `normalizeIpv4`; pred insertom `getPlayerByMcName` (→ 409 `nick_taken`) a `getPlayerByDiscordId` (→ 409 `discord_taken` s nickom existujúceho); insert; chybu unique constraint z D1 preložiť na 409 `nick_taken`/`discord_taken` (fallback `discord_taken` podľa správy). Patch: `mcName` z `c.req.param("mcName")` normalizovať; `readJsonObject`; `if (!("ipv4" in body))` → 400 `invalid_request`; hodnota null/"" → null, inak `normalizeIpv4` alebo 400; `setPlayerIpv4`; null → 404; vráť `{player: toPlayerDto(row)}`. Delete: `deletePlayer`; false → 404; true → `{ok:true}`.

Check (`src/routes/check.ts`): jediný `POST /check` (mount na `/api/check`); config cez `readConfig`; Bearer token z `Authorization` (presne `Bearer ` prefix, case-sensitive), porovnaj `constantTimeEqual` s `cfg.pluginApiKey`; neúspech → 401 `{error:"unauthorized"}`; `readJsonObject` null → 400 `invalid_request`; `mcName = normalizeMcName(body.mcName)`, `ip = normalizeIp(body.ip)`; ak buď null → 400 `invalid_request`; `row = getPlayerByMcName`; ak null → 200 `{allow:false, reason:"not_linked"}`; ak `!row.ipv4 && !row.ipv6` → 200 `{allow:false, reason:"no_ip", mcName: row.mc_name}`; ak `ipMatches(row, ip.value)` → 200 `{allow:true, mcName: row.mc_name}`; inak 200 `{allow:false, reason:"ip_mismatch", mcName: row.mc_name}`.

- [ ] **Step 4: Spustiť všetky testy a typecheck**

Run: `cd site && npm test && npm run typecheck` — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add site
git commit -m "feat(site): add admin and plugin check api"
```

---

### Task 4: Statické základy webu, pixel-art generátor a domovská stránka

**Files:**
- Create: `site/scripts/generate-art.mjs`, `site/public/assets/art/*.svg` (generované), `site/public/assets/fonts/*.woff2` + `OFL-*.txt`, `site/public/_headers`, `site/public/robots.txt`, `site/public/404.html`
- Create: `site/public/assets/base.css`, `site/public/assets/home.css`, `site/public/assets/common.js`, `site/public/assets/home.js`, `site/public/index.html`

**Interfaces:**
- Produces art súbory: `logo-heart.svg` (11×10 px grid, 4× = 44×40), `heart.svg` (41×39 grid, 12× = 492×468), `heart-small.svg` (41×39, 10× = 410×390), `bee.svg` (18×14, 6× = 108×84), `drips.svg` (30 stĺpcov × 8 px, 240×40), `icon-pad.svg` (24×20, 4×), `icon-globe.svg` (24×18, 4× = 96×72; CSS `object-fit: contain`), `icon-pick.svg` (16×16, 5× = 80×80). Všetky SVG majú `shape-rendering="crispEdges"`, `role="img"`, `aria-label`.
- Produces `common.js` exports: `api(path, options?)`, `class ApiError extends Error { status; code }`, `copyText(text)`, `toast(message, tone?)`, `formatRelative(iso, nowMs?)`, `createAvatar(user, extraClass?)`, `bindLogout(root?)`.
- `_headers` CSP: `default-src 'self'; img-src 'self' data: https://cdn.discordapp.com; style-src 'self'; script-src 'self'; connect-src 'self' https://api4.ipify.org; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` + `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy: geolocation=(), microphone=(), camera=()`; pre `/app*` a `/admin*` aj `X-Robots-Tag: noindex`.

- [ ] **Step 1: Vytvoriť generátor pixel-artu a vygenerovať assety**

`scripts/generate-art.mjs` vznikne z mockup generátorov (`/tmp/opencode/medovnik-mockup/gen-heart.mjs` + `gen-art.mjs` + pickaxe map z `icon-pick.svg`): srdce s vrstvami kôrky, polevová border linka (depth 5 biela, depth 6 `#dcc3a0`), monogram M (2px ťahy, tieň `#7e3e18`), červené bobuľky, highlighty; `heart.svg` a `heart-small.svg` líšia sa iba `width`/`height`; `drips.svg` je blokový medový prechod (paleta `#f4ad45`→`#e89a2e`); `icon-pick.svg` používa mapu z mockupu s paletou `K #17453c, M #7cc6a2, L #c3f3dd, m #58a886, H #e0a04a, h #c28136, d #9a5c24, D/N #2d140c`; `icon-globe.svg` 24×18 (šírka riadkov 24, výška 18). Skript zapisuje do `public/assets/art/` a na konci overí, že všetky riadky máp majú rovnakú dĺžku (throw pri chybe). Spustiť `npm run art`; Expected: 8 SVG súborov, exit 0.

- [ ] **Step 2: Pridať fonty a hlavičky**

Skopírovať `/tmp/opencode/medovnik-mockup/fonts/{pixelify-latin.woff2,pixelify-latin-ext.woff2,bricolage-latin.woff2,bricolage-latin-ext.woff2}` do `public/assets/fonts/`; pridať licenčné súbory OFL (stiahnuť z Google Fonts GitHub repozitárov `ofl/pixelifysans/OFL.txt` a `ofl/bricolagegrotesque/OFL.txt`). Vytvoriť `_headers`, `robots.txt` (`Allow: /`, `Disallow: /app`, `Disallow: /admin`), `404.html` (tmavá stránka s logo srdiečkom, pixel včielkou, textom „Táto stránka neexistuje.“ a tlačidlom „Späť domov“; `<meta name="robots" content="noindex">`).

- [ ] **Step 3: Napísať `base.css`, `common.js`, `home.css`, `home.js`, `index.html`**

`base.css`: @font-face s `unicode-range` ako v mockupe, tokeny, reset, `.container` (max 1220 px), skip link, `.btn` varianty (`--small`, `--ghost`, `--paper`, `--wide`), `.text-link`, `.nav`, `.brand`, `.brand__mark`, `.brand__name`, `.nav__right`, `.nav__link`, `.pix`, `.hard-shadow`, `.avatar` (38 px, varianty `--mint`, `--sky`, `--poppy`, `--img` s `object-fit: cover`), `.toast`, `.empty`, focus štýly, `.sr-only`, `.nowrap`, `.skip`.

`home.css`: hero (tmavé pozadie s dither maskou, 2-stĺpcový grid, H1 `clamp(3.6rem, 7.35vw, 6.55rem)` s tvrdeným tieňom `#5e2f15`, `art-stage` 492 px, srdce, včielka s `bee-bob`, tooltip „IP povolená“), drip divider, icing sekcia `.steps` + `.recipe` (3 stĺpce, dotted oddeľovače, čísla krokov, pixel ikony), FAQ `<details>`, footer; media queries 1040 px a 700 px; `prefers-reduced-motion`; animácie `.js .art-heart` (`heart-land`), `.art-tag` (`tag-in`), `.art-bee` (`bee-in` + `bee-bob`) presne ako v mockupe. CTA tlačidlo v hero: `.btn` s Discord SVG ikonou a `<span data-cta-label>Prihlásiť cez Discord</span>`. Poznámka: v `home.css` používať `url("../art/drips.svg")` (relatívne k CSS súboru).

`index.html`: štruktúra a texty ako schválený mockup, ale **podnadpis hero**: „Súkromný Minecraft server našej partie. Keď sa ti zmení IP, už nemusíš písať adminovi — Medovník si ju zapamätá.“ Nemá inline skripty/štýly; `<html lang="sk" class="js">`; `<script type="module" src="/assets/home.js"></script>` na konci body. Odkazy: brand `/`, nav CTA `/auth/login` s `data-cta="nav"`, hero CTA `/auth/login` s `data-cta="primary"`, footer odkazy `/admin`, `/app`; anchor `#ako-to-funguje`. Všetky obrázky majú `width`/`height` a `alt` (dekoratívne `alt=""`, `aria-hidden="true"`).

`common.js`: `api(path, {method="GET", body, signal}={})` → fetch s `credentials:"same-origin"`, `Accept: application/json`; ak `body !== undefined`: `Content-Type: application/json` a `JSON.stringify(body)`; parsuj JSON (pri ne-JSON vráť null); ak `!res.ok` hod `new ApiError(res.status, json?.error ?? "http_error", json?.message ?? "Niečo sa pokazilo. Skús to znova.")`; vráť JSON. `copyText`: `navigator.clipboard.writeText`, fallback skryté textarea + `document.execCommand("copy")`; pri zlyhaní hod Error. `toast(message, tone="success")`: jeden fixed element v spodku, `role="status"`, trieda `toast toast--{tone}`, zmizne po 3200 ms (starý odstráň). `formatRelative(iso, nowMs=Date.now())`: `Intl.RelativeTimeFormat("sk", {numeric:"auto"})`; < 45 s „práve teraz“, minúty do 60, hodiny do 24, dni do 14, inak dátum `toLocaleDateString("sk-SK")`. `createAvatar(user, extraClass="")`: ak `user.avatarUrl` → `<img class="avatar avatar--img …" src alt="" width="38" height="38">` s `error` listenerom, ktorý ho nahradí iniciálou; inak `<span class="avatar avatar--{mint|sky|poppy} …">` s prvým znakom `displayName` (fallback `username`) uppercase; farba deterministicky podľa poslednej číslice `user.id`. `bindLogout(root=document)`: klik na `[data-logout]` → `api("/auth/logout", {method:"POST", body:{}})` → `location.href="/"`.

`home.js`: `api("/api/me")` (chyby ticho ignoruj); ak `authenticated`: `[data-cta="primary"]` → `href="/app"`, label „Otvoriť môj profil“; `[data-cta="nav"]` → `href="/app"`, text „Môj profil“. Inak ponechaj default.

- [ ] **Step 4: Overiť build a statické načítanie**

Run: `cd site && npm run art && npm run build` — Expected: build prejde (Assets directory recognized, 8 SVG + fonts + html). Spustiť `npm run dev` na pozadí a `curl -sI http://localhost:8787/` → 200, `content-type: text/html`; `curl -s http://localhost:8787/assets/art/heart.svg | head -c 80` obsahuje `<svg`. Vizuálna kontrola landing page cez headless Chrome screenshot (1440 px a 390 px) a `read` na screenshot; skontroluj, že srdce, včielka, ikony a fonty sa načítajú a nič nepreteká. Server po kontrole zastav.

- [ ] **Step 5: Commit**

```bash
git add site
git commit -m "feat(site): add landing page and pixel art"
```

---

### Task 5: Profil `/app`, admin `/admin` a ich JS stavy

**Files:**
- Create: `site/public/app.html`, `site/public/admin.html`, `site/public/assets/app.css`, `site/public/assets/app.js`, `site/public/assets/admin.js`
- Modify: `site/public/assets/common.js` (iba ak treba helper), `site/public/assets/base.css` (zdieľané page štýly)

**Interfaces:**
- Consumes: `common.js` exporty, API kontrakt z Task 2/3, art súbory z Task 4.
- Produces stránky: `/app` (stavy loading / logged-out / unlinked / linked + sync / auth_error banner) a `/admin` (loading / logged-out / forbidden / admin). HTML kostra oboch: statický `<header>` s brandom a `<div id="nav-actions" class="nav__right"></div>`, `<main class="page"><div class="container page__inner" id="app-root|admin-root"></div></main>`, `<noscript>` hláška, externý modul `/assets/app.js` alebo `/assets/admin.js`.

- [ ] **Step 1: Napísať `app.css`**

Z mockup `mockup.css` (sekcie page/nav user/avatar/badge/profile/pass/art/admin/players/responsive) presunúť do `base.css` (zdieľané tokeny/nav/avatar/btn) a `app.css` (page, profile, pass, admin, players, toast). Pridať chýbajúce stavy:
- `.alert` (padding 13px 16px, border 3px, font-weight 600, margin) varianty `--error` (poppy bg tint + border poppy), `--warning` (honey tint), `--success` (mint tint), `--info`; v tmavom kontexte čitateľné (tmavý text na svetlom tint alebo svetlý text na tmavom s farebným borderom).
- `.alert__action` malé textové tlačidlo/odkaz.
- `.state-card` (icing karta pre logged-out/unlinked/forbidden stavy, max-width 640 px, border 3px, hard honey shadow, padding 28–32 px), `.state-card__title` (Pixelify 2rem), `.state-card__text`, `.id-chip` (tmavý chip s Discord ID, `user-select: all`, tabular nums, lámanie), `.mini-steps` (číslovaný zoznam 1–2 krokov v unlinked karte, bez card-gridu), `.logged-out` (nadpis + text + CTA).
- `.avatar--img { object-fit: cover; padding: 0; display: block; }`, `.pass__discord-name` a `.discord-fallback`.
- `.stamp[hidden] { display: none; }`; `.pass.is-fresh` voliteľne; `.confetti` kontajner `position:absolute; inset:0; pointer-events:none; overflow:hidden;` a `.confetti__bit` (8×8 px blok, farba honey/mint/icing/poppy, animácia `confetti-fall` 900 ms steps(6,end) forwards; pod `prefers-reduced-motion` žiadna animácia a kontajner skrytý).
- `.btn[aria-busy="true"] .btn__spinner` / busy text; `.skeleton` (bloky s animovaným `steps()` shimmerom iba ak nie reduced-motion), `.loading-note`.
- `.players__count` a `.empty`; admin inline edit: `.player__edit` (flex gap 8, input 150 px, border 3px, height 40), `.player__confirm` (inline text + dvojica tlačidiel), `.form-error` (červený text pod formulárom / pri riadku), `.form-success` (zelený text).
- Mobilné pravidlá pre všetky nové bloky; breakpointy 1040 px a 700 px. Rešpektovať `prefers-reduced-motion`.

- [ ] **Step 2: Implementovať `app.js`**

Pri načítaní: prečítať `?auth_error=1` (banner `alert--error` „Prihlásenie cez Discord sa nedokončilo. Skús to znova.“ s tlačidlom/odkazom „Skúsiť znova“ na `/auth/login`); `api("/api/me")`.
- chyba `/api/me` → render error state s tlačidlom „Skúsiť znova“ (reload).
- `!data.authenticated`: `#nav-actions` = odkaz „Prihlásiť sa“ (`/auth/login`); root = logged-out view (H1 „Tento profil je len pre prihlásených.“, text, CTA „Prihlásiť cez Discord“ → `/auth/login`).
- `authenticated`: `#nav-actions` = odkaz „Domov“ (ak nie sme na `/`), user chip s `createAvatar(user)` a menom, tlačidlo „Odhlásiť“ s `data-logout`; `bindLogout()`.
  - `!linked`: unlinked view: H1 „Tento Discord zatiaľ nie je prepojený.“, text „Pošli adminovi svoje Discord ID a Minecraft nick. Keď ťa pridá, klikni na Skontrolovať znova.“, karta s avatarom, menom, `@username`, `.id-chip` s Discord ID a tlačidlom „Skopírovať moje Discord ID“ (po kliku `copyText(user.id)` → `toast("Discord ID skopírované")`, pri chybe `toast("Nepodarilo sa skopírovať. Označ ID ručne.", "error")`), mini kroky 1–2, tlačidlo „Skontrolovať znova“ (busy → znova `api("/api/me")`; ak `linked` → prepni na linked view a spusti auto-sync; inak `toast("Zatiaľ nič. Skús to o chvíľu znova.", "info")`), plus text „IP vidíš len ty a admin.“; na `window` focus nerob nič automatické (žiadne polling).
  - `linked`: dashboard podľa mockupu (H1 „IP je uložená.“ + `<br>` + „Môžeš hrať.“; lead podľa mockupu; `pass` karta; pravá art scéna s `heart-small.svg`; `art-note`). Dynamické hodnoty cez `textContent`: nick, „Prepojené s Discordom @{uname}“ (ak `@uname` chýba, použi Discord ID), avatar, IP (`ipv4 ?? ipv6 ?? "Ešte bez IP"`), updated (`formatRelative(ipUpdatedAt)` alebo „zatiaľ neaktualizované“), server adresa `serverAddress` + `:port` ak `serverPort` (ak `serverAddress` null, sekciu adresy skry). Tlačidlo „Aktualizovať IP“, tlačidlo „Skopírovať adresu“ (skopíruje adresu servera; toast „Adresa skopírovaná“), status „Overené pri otvorení stránky“ a „IP vidíš len ty a admin.“ Stamp „Hotovo!“ je na začiatku skrytý (`hidden`).
  - `syncIp({manual})`: zablokuj tlačidlo (`disabled`, `aria-busy="true"`, text „Aktualizujem…“), zobraz stav v `#flash`/live oblasti; `detectIpv4(url)`: `fetch(url, {cache:"no-store", signal: AbortSignal.timeout(3500)})`, parsuj JSON `.ip` alebo text, ak nevyzerá ako IPv4 (`^\d{1,3}(\.\d{1,3}){3}$`) → undefined; chyby → undefined. `api("/api/ip", {method:"POST", body:{ipv4}})`.
    - úspech bez warningu: aktualizuj IP + updated; zobraz stamp; ak `manual` → `toast("IP aktualizovaná")` + confetti (ak nie reduced-motion); pri auto-sync iba zobraz stamp a v live oblasti „IP je aktuálna.“ (bez toastu). Ak `ipv4` je null a `ipv6` existuje, zobraz warning alert „IPv4 sa nepodarilo zistiť. Skús vypnúť VPN alebo inú sieť a aktualizovať IP znova.“
    - úspech s `warning === "ipv4_unknown"`: aktualizuj zobrazenú IP (zachovanú IPv4/IPv6) + updated; zobraz warning alert „IPv4 sa teraz nedala overiť. Zostala uložená predchádzajúca adresa — ak sa nevieš pripojiť, vypni VPN a klikni na Aktualizovať IP.“; stamp nemení stav (ak už bol viditeľný, nechaj).
    - chyba (siete / API): zobraz error alert „IP sa nepodarilo aktualizovať. Skús to znova.“ + tlačidlo „Skúsiť znova“; zachovaj staré hodnoty karty; tlačidlo vráť do aktívneho stavu.
    - na konci vždy obnov tlačidlo (text „Aktualizovať IP“, `aria-busy="false"`, `disabled=false`).
  - Po vykreslení linked view zavolaj `syncIp({manual:false})` raz. Ak by `linked` po `Skontrolovať znova` už nebol, prejdi na unlinked. Všetky event handlery viaž po každom rendere.
  - Bezpečnosť: žiadne `innerHTML` s hodnotami z API (okrem statických šablón bez dát); používaj `document.createElement` + `textContent`. Escapovanie nie je potrebné, lebo nikdy nevkladáme dáta cez HTML.

- [ ] **Step 3: Implementovať `admin.js` a `admin.html`**

Pri načítaní `api("/api/me")`:
- neprihlásený → `#nav-actions` „Prihlásiť sa“ → `/auth/login?next=/admin`; root = logged-out view s CTA „Prihlásiť sa cez Discord“ → `/auth/login?next=/admin` a textom „Po prihlásení sa vrátiš späť do administrácie.“
- prihlásený neadmin → nav s avatarom + Odhlásiť; root = forbidden view „Táto stránka je len pre admina.“ + odkaz „Späť domov“ (`/`).
- admin → nav „Domov“ + badge „Admin“ + avatar + meno + Odhlásiť; root = admin view podľa mockupu: hlavička „Hráči“ + popis; `.panel-paper` s formulárom (ID `add-form`; polia `name="mcName"`, `name="discordId"`, `name="ipv4"`; `novalidate`; tlačidlo „Pridať hráča“; `#add-error` a `#add-status` live oblasti); `<details class="admin-help">`; sekcia hráčov s `#players-count`, `#players-hint`, `#players-body`; prázdny stav s včielkou. Po načítaní `loadPlayers()` → `GET /api/admin/players`; pri 401/403 prekresli podľa stavu.
- Pridanie: na submit `preventDefault`; klientsky trim; ak prázdne nick/ID alebo zjavne neplatné, zobraz chybu v `#add-error` (rovnaké hlášky ako API); inak `POST /api/admin/players` s `{mcName, discordId, ipv4: ipv4.trim() || undefined}`; busy na tlačidle; úspech → reset form, `#add-status` „Hráč {nick} pridaný.“, `loadPlayers()`, focus späť na nick; chyba `ApiError` → `#add-error.textContent = err.message`; vždy obnov tlačidlo.
- Riadky: pre každého hráča createElement: avatar (`createAvatar({id: discordId, displayName: nick, avatarUrl: discordAvatarUrl, username: discordUsername ?? discordId}, "")`), nick, Discord info (`@username · ID` ak username, inak len ID), IP (`ipv4 ?? ipv6 ?? "Ešte bez IP"`, ak obe tak `ipv4` + `<small>+ IPv6</small>`), updated (`formatRelative(ipUpdatedAt)` alebo „—“), akcie „Upraviť IP“ a „Odstrániť“ s `aria-label` obsahujúcim nick. Všetky dynamické texty cez `textContent`.
- Inline úprava IP: klik „Upraviť IP“ → v bunku IP nahraď obsah inputom (hodnota `ipv4 ?? ""`, placeholder „85.248.12.34“, `aria-label` „Nová IPv4 adresa pre {nick}“) + tlačidlá „Uložiť“ a „Zrušiť“; skry akcie riadku. Uložiť: prázdne → `null`, inak string; `PATCH /api/admin/players/${encodeURIComponent(mcName)}` s `{ipv4}`; busy; úspech → `loadPlayers()`, `#players-status` „IP pre {nick} uložená.“ / pri null „IP pre {nick} vymazaná.“; chyba → chybový text v riadku (napr. `invalid_ip`), ostane v edit mode. Zrušiť → `loadPlayers()` (alebo obnov pôvodný riadok).
- Odstránenie: prvý klik prepne akcie na text „Naozaj odstrániť?“ + tlačidlá „Odstrániť“ (danger) a „Zrušiť“; potvrdenie → `DELETE`; úspech → `loadPlayers()`, status „Hráč {nick} odstránený.“; chyba → status chyby; Zrušiť obnoví akcie. Po každej zmene `loadPlayers()` znova načíta zoznam a počet.
- `admin.html` neobsahuje dáta, iba kostru; všetky statické texty môžu byť v JS šablónach (bez API hodnôt).

- [ ] **Step 4: Overiť syntax a lokálne načítanie**

Run: `cd site && for f in public/assets/*.js scripts/*.mjs; do node --check "$f" || exit 1; done` — Expected: exit 0. Skontroluj, že HTML neobsahuje `style=` ani inline `<script>`: `grep -nE 'style=|<script>' public/*.html` nesmie nájsť nič. Plné správanie stavov over v Task 8.

- [ ] **Step 5: Commit**

```bash
git add site
git commit -m "feat(site): add profile and admin frontends"
```

---

### Task 6: Fabric mod — Gradle kostra, config, hlášky, HTTP klient a testy

**Files:**
- Create: `mod/settings.gradle`, `mod/build.gradle`, `mod/gradle.properties`, `mod/gradlew`, `mod/gradlew.bat`, `mod/gradle/wrapper/gradle-wrapper.jar`, `mod/gradle/wrapper/gradle-wrapper.properties`
- Create: `mod/src/main/java/sk/medovnik/ipguard/{MedovnikIpGuard.java, Config.java, Messages.java, CheckDecision.java, CheckService.java}`
- Create: `mod/src/main/resources/fabric.mod.json` (bez mixins poľa — to pridá Task 7)
- Create: `mod/src/test/java/sk/medovnik/ipguard/{MessagesTest.java, ConfigTest.java, CheckServiceTest.java}`

**Interfaces:**
- `record CheckDecision(boolean allow, String reason, String message)`; statické fabriky `allow()`, `deny(String reason, String message)`.
- `final class Config` s `public final boolean enabled; public final String apiUrl; public final String apiKey; public final String siteUrl; public final int timeoutMs; public final boolean failOpen;` — konštruktor `Config(boolean enabled, String apiUrl, String apiKey, String siteUrl, int timeoutMs, boolean failOpen)`; `static Config defaults()`; `static Config loadOrCreate(Path configDir)` (súbor `medovnik-ipguard.json`, pri chýbajúcom zapíše defaulty, pri neplatnom JSON loguje a vráti defaulty); `boolean isUsable()` = `enabled && apiUrl != null && !apiUrl.isBlank() && apiKey != null && !apiKey.isBlank() && !apiKey.equals("REPLACE_WITH_PLUGIN_API_KEY")`; `siteUrl` normalizovaný bez trailing slash.
- `final class Messages`: `static String deny(String reason, String nick, String siteUrl)`, `static String unavailable()`, `static String missingConfig()`.
- `final class CheckService`: `CheckService(Config config, HttpClient httpClient, Gson gson)`; `CheckService(Config config)` (vytvorí `HttpClient.newBuilder().connectTimeout(Duration.ofMillis(config.timeoutMs)).followRedirects(HttpClient.Redirect.NEVER).build()` a `new Gson()`); `CheckDecision check(String mcName, String ip)`.
- `final class MedovnikIpGuard implements ModInitializer`: `onInitialize()` načíta config z `FabricLoader.getInstance().getConfigDir()`, vytvorí `CheckService`, zaloguje zhrnutie (enabled, apiUrl, failOpen, timeoutMs; bez apiKey); `public static CheckDecision check(String mcName, String ip)` (lazy init ak service null, deleguje, loguje `ALLOW {nick} from {ip}` alebo `DENY {nick} from {ip}: {reason}`; pri neočakávanej výnimke podľa `failOpen` vráti allow alebo `deny("unavailable", Messages.unavailable())`).

- [ ] **Step 1: Pridať Gradle kostru**

Skopírovať wrapper z Fabric example mod vetvy `1.21.1` (`gradlew`, `gradlew.bat`, `gradle/wrapper/gradle-wrapper.jar`, `.properties` s Gradle 9.9.4). `settings.gradle`: `rootProject.name = 'medovnik-ipguard'`, pluginManagement repozitáre Fabric (`https://maven.fabricmc.net/`), mavenCentral, gradlePluginPortal. `gradle.properties`: `org.gradle.jvmargs=-Xmx1G`, `org.gradle.parallel=true`, `minecraft_version=1.21.1`, `yarn_mappings=1.21.1+build.3`, `loader_version=0.20.1`, `loom_version=1.20-SNAPSHOT`, `mod_version=1.0.0`, `maven_group=sk.medovnik`, `archives_base_name=medovnik-ipguard`. `build.gradle`: plugins `id 'net.fabricmc.fabric-loom-remap' version "${loom_version}"`, `id 'java'`; dependencies `minecraft "com.mojang:minecraft:${project.minecraft_version}"`, `mappings "net.fabricmc:yarn:${project.yarn_mappings}:v2"`, `modImplementation "net.fabricmc:fabric-loader:${project.loader_version}"`, testy JUnit 5 (`org.junit:junit-bom:5.11.4`, `junit-jupiter`, `junit-platform-launcher`); `java { toolchain { languageVersion = JavaLanguageVersion.of(21) }; withSourcesJar() }`; `tasks.withType(JavaCompile).configureEach { options.release = 21 }`; `test { useJUnitPlatform() }`; `processResources` expanduje `version` v `fabric.mod.json`; `base { archivesName = project.archives_base_name }`. Ak by `fabric-loom-remap` s Yarn mappings nefungoval, použiť klasický `id 'fabric-loom' version '1.11-SNAPSHOT'` s Gradle 8.14 wrapperom (overiť `./gradlew --version` a `./gradlew tasks`).

- [ ] **Step 2: Napísať failing JUnit testy**

`MessagesTest`: `deny("not_linked","Samo_Nozky","https://mc.example.test/")` obsahuje `https://mc.example.test` (bez dvojitého `/` na konci vety) a text „Tento Minecraft nick nie je prepojený cez Medovník.“; `no_ip` obsahuje nick a URL; `ip_mismatch` obsahuje nick, URL a „Tvoja IP sa nezhoduje s uloženou IP pre Samo_Nozky.“; `deny("unknown", ...)` vráti neprázdny text s URL; `unavailable()` a `missingConfig()` sú neprázdne a neobsahujú `null`.

`ConfigTest`: `defaults()` má `enabled=true`, `failOpen=false`, `timeoutMs=3000`, `siteUrl="https://medovnik.example.sk"`, `isUsable()==false`; `loadOrCreate(tmpDir)` vytvorí `medovnik-ipguard.json` a vráti defaulty; po zápise JSON s `enabled:false, failOpen:true, timeoutMs:1500, apiUrl:"https://x.test/api/check", apiKey:"k", siteUrl:"https://x.test/"` vráti tieto hodnoty a `siteUrl=="https://x.test"`; neplatný JSON vráti defaulty (a nezapíše nový súbor cez existujúci).

`CheckServiceTest` (JDK `HttpServer` na `127.0.0.1:0`, každý test vlastný handler; helper `service(handler, failOpen, timeoutMs)`; `AtomicReference<String> auth`, `AtomicReference<String> body`):
- allow: handler overí `POST`, `Authorization: Bearer test-key`, `Content-Type` začína `application/json`, telo JSON má `mcName="Samo_Nozky"`, `ip="85.248.12.34"`; odpovie 200 `{"allow":true}` → `CheckDecision.allow()==true`.
- deny reason: 200 `{"allow":false,"reason":"ip_mismatch"}` → `allow=false`, `reason="ip_mismatch"`, `message` obsahuje „Tvoja IP sa nezhoduje s uloženou IP pre Samo_Nozky.“ a `siteUrl`.
- `not_linked` a `no_ip` rovnako vracajú príslušnú hlášku.
- 401 → `failOpen=false`: `allow=false`, `reason="unavailable"`, hláška `Messages.unavailable()`; `failOpen=true`: `allow=true`.
- 500 → rovnako podľa `failOpen`.
- malformed JSON (200 `not-json`) → podľa `failOpen` ako unavailable.
- timeout (handler spí 500 ms, `timeoutMs=150`; `HttpServer` executor `Executors.newCachedThreadPool()`; vždy `server.stop(0)` v `finally`) → unavailable / allow podľa `failOpen`.
- `Config.defaults()` (neusable) s `failOpen=false` → `allow=false`, hláška `Messages.missingConfig()`; `enabled=false` → `allow=true` bez volania HTTP.

- [ ] **Step 3: Spustiť testy, overiť pád**

Run: `cd mod && ./gradlew test` — Expected: FAIL (triedy neexistujú; prvý beh stiahne Minecraft/Yarn/Loom, môže trvať dlhšie).

- [ ] **Step 4: Implementovať `CheckDecision`, `Messages`, `Config`, `CheckService`, `MedovnikIpGuard` a `fabric.mod.json`**

`CheckService.check` presne: ak `!config.enabled` → `CheckDecision.allow()`; ak `!config.isUsable()` → log error + `config.failOpen ? allow() : deny("unavailable", Messages.missingConfig())`; zostav JSON cez Gson `JsonObject` (`mcName`, `ip`) a `HttpRequest` s timeoutom `Duration.ofMillis(config.timeoutMs)`, hlavičkami `Content-Type`, `Accept`, `Authorization: Bearer <key>`; `httpClient.send(req, BodyHandlers.ofString(StandardCharsets.UTF_8))`; 200 → parsovať `JsonObject` (ak `allow` je boolean true → allow; ak false → `reason = obj.has("reason") ? obj.get("reason").getAsString() : "denied"`, `deny(reason, Messages.deny(reason, mcName, config.siteUrl))`; inak → unavailable); 401/403 → log warning bez kľúča + fail policy (allow ak failOpen, inak unavailable); ostatné statusy / `IOException` / `InterruptedException` (obnoviť interrupt flag) / `JsonParseException` → log warning + fail policy. Nikdy neloguj `apiKey` ani celý `Authorization` (iba “API rejected credentials (HTTP 401)”). Logovanie cez `LoggerFactory.getLogger("Medovnik IP Guard")`.

`fabric.mod.json`: `schemaVersion:1`, `id:"medovnik_ipguard"`, `version:"${version}"`, `name:"Medovník IP Guard"`, `description`, `authors:["Medovník"]`, `license:"MIT"`, `environment:"server"`, `entrypoints.server:["sk.medovnik.ipguard.MedovnikIpGuard"]`, `depends:{ "fabricloader": ">=0.16.0", "minecraft": "~1.21.1", "java": ">=21" }` (bez `mixins` — Task 7). `MedovnikIpGuard` používa `org.slf4j.Logger`/`LoggerFactory` a `net.fabricmc.api.ModInitializer`, `net.fabricmc.loader.api.FabricLoader`.

- [ ] **Step 5: Spustiť testy a build**

Run: `cd mod && ./gradlew test` — Expected: PASS. (Build jar až v Task 7 po pridaní mixinu.)

- [ ] **Step 6: Commit**

```bash
git add mod
git commit -m "feat(mod): add fabric ip guard core"
```

---

### Task 7: Fabric mixin — overenie IP pred vstupom do hry

**Files:**
- Create: `mod/src/main/java/sk/medovnik/ipguard/mixin/ServerLoginNetworkHandlerMixin.java`, `mod/src/main/resources/medovnik-ipguard.mixins.json`
- Modify: `mod/src/main/resources/fabric.mod.json` (pridať `"mixins": ["medovnik-ipguard.mixins.json"]`)

**Interfaces:**
- Consumes: `MedovnikIpGuard.check(String mcName, String ip): CheckDecision`.
- Produces: mixin cielený na `net.minecraft.server.network.ServerLoginNetworkHandler#sendSuccessPacket(GameProfile)` (Yarn `1.21.1+build.3`), ktorý pred odoslaním login success zavolá kontrolu a pri zamietnutí odpojí hráča.

- [ ] **Step 1: Napísať mixin a konfiguráciu**

`medovnik-ipguard.mixins.json`: `{ "required": true, "package": "sk.medovnik.ipguard.mixin", "compatibilityLevel": "JAVA_21", "mixins": ["ServerLoginNetworkHandlerMixin"], "injectors": { "defaultRequire": 1 }, "minVersion": "0.8" }`.

`ServerLoginNetworkHandlerMixin`:

```java
@Mixin(ServerLoginNetworkHandler.class)
public abstract class ServerLoginNetworkHandlerMixin {
    @Shadow @Final private ClientConnection connection;
    @Shadow public abstract void disconnect(Text reason);

    @Inject(method = "sendSuccessPacket", at = @At("HEAD"), cancellable = true)
    private void medovnik$checkIp(GameProfile profile, CallbackInfo ci) {
        String ip = "";
        SocketAddress address = this.connection.getAddress();
        if (address instanceof InetSocketAddress inet && inet.getAddress() != null) {
            ip = inet.getAddress().getHostAddress();
        }
        CheckDecision decision = MedovnikIpGuard.check(profile.getName(), ip);
        if (!decision.allow()) {
            this.disconnect(Text.literal(decision.message()));
            ci.cancel();
        }
    }
}
```

Poznámka: `connection` je v targete package-private final; `@Shadow @Final private ClientConnection connection;` je štandardný Mixin spôsob. Ak by ho Loom/Java neakceptoval, použiť `@Shadow @Final ClientConnection connection;` s `@Accessor` alebo overiť signatúru; názov metódy `sendSuccessPacket` overiť proti Yarn `1.21.1+build.3` (`javap`/dekompilovaná trieda v Loom cache). Cieľom je odmietnuť ešte pred `login success`, nie až v `PlayerManager#onPlayerConnect`.

- [ ] **Step 2: Zbuildovať mod**

Run: `cd mod && ./gradlew build` — Expected: BUILD SUCCESSFUL, `build/libs/medovnik-ipguard-1.0.0.jar` existuje (bez `-sources`), testy zelené. Ak compile zlyhá na `@Shadow`/`sendSuccessPacket`, opraviť podľa chyby a znova.

- [ ] **Step 3: Overiť načítanie modu a mixinu na dev serveri**

V `mod/` spustiť `./gradlew runServer` s `--nogui` (na pozadí / `timeout 120`), po štarte skontrolovať log: obsahuje `Medovník IP Guard` a `Loading 1 mods`/`medovnik_ipguard`, žiadne `Mixin apply failed` ani `InjectionError`; server zastaviť. `run/` je v `.gitignore`; ak si hra vyžiada EULA, prijať iba lokálne `run/eula.txt` (necommitovať). Ak `runServer` nie je možné dokončiť (napr. prostredie bez potrebných sťahovaní), zaznamenať to v zhrnutí; `./gradlew build` musí prejsť.

- [ ] **Step 4: Commit**

```bash
git add mod
git commit -m "feat(mod): enforce ip check during login"
```

---

### Task 8: Dev helper, README a end-to-end overenie

**Files:**
- Create: `site/scripts/dev-session.mjs`, `README.md`
- Modify: `site/.dev.vars.example` (finálne hodnoty a komentáre), `site/package.json` (ak treba doplniť skript)

**Interfaces:**
- `scripts/dev-session.mjs`: CLI `node scripts/dev-session.mjs --uid <id> [--username <name>] [--name <display>] [--avatar <hash>] [--days 7]`; načíta `SESSION_SECRET` z `.dev.vars` (alebo env), vytvorí token rovnakého formátu ako `signSession`, vypíše `medovnik_session=<token>` na stdout (vhodné pre `curl -H "Cookie: $(node scripts/dev-session.mjs --uid ...)"`). Nie je to produkčná route.

- [ ] **Step 1: Implementovať `dev-session.mjs` a `.dev.vars.example`**

`.dev.vars.example`: `PUBLIC_URL=http://localhost:8787`, `DISCORD_CLIENT_ID=...`, `DISCORD_CLIENT_SECRET=...`, `SESSION_SECRET=` (aspoň 32 znakov; vygenerovať `openssl rand -hex 32`), `PLUGIN_API_KEY=` (aspoň 16 znakov), `ADMIN_DISCORD_IDS=...`, `MC_SERVER_ADDRESS=play.medovnik.sk`, `MC_SERVER_PORT=`, `IPV4_LOOKUP_URL=https://api4.ipify.org?format=json` s komentármi, čo je tajné. Skript `dev-session.mjs` používa `node:crypto` `createHmac("sha256", secret)`, base64url a rovnaký payload `{uid,uname,name,avatar,iat,exp}`; over, že výsledok je akceptovaný `/api/me` (následne v kroku 3).

- [ ] **Step 2: Napísať `README.md`**

Sekcie: čo to je a ako to funguje (pull model, diagram vetiev), štruktúra repa; lokálne spustenie webu (Node 24, `cd site && npm install`, `.dev.vars`, `npm run db:migrate:local`, `npm run dev`); nastavenie Discord aplikácie (redirect URI `http://localhost:8787/auth/callback` a `https://<doména>/auth/callback`, scope identify, kam patria ID/tajomstvá); nasadenie (D1 create + migrations remote, `wrangler secret put`, `[vars]`/`PUBLIC_URL`, `npm run build`, `npm run deploy`, poznámka o `_headers` CSP ak sa zmení `IPV4_LOOKUP_URL`); admin postup (kde zistiť Discord ID, kamarát si ho vie skopírovať na `/app`); Fabric mod (build `./gradlew build`, jar do `mods/`, config `config/medovnik-ipguard.json` s `apiUrl`, `apiKey`, `siteUrl`, `timeoutMs`, `failOpen`, `enabled`; odstrániť/disable starý IP whitelist mod, vanilla whitelist nechať zapnutý; offline režim upozornenie); testy (`npm test`, `npm run typecheck`, `npm run build`, `./gradlew test build`); bezpečnosť a súkromie; troubleshooting (VPN, IPv4 vs IPv6, `ipv4_unknown`, fail-closed, cookies na `localhost`); obmedzenia (bez samoobslužného párovania, jeden server). Príkazy musia byť kopírovateľné.

- [ ] **Step 3: End-to-end lokálne overenie webu**

1. `cd site && npm run db:migrate:local` (s `.dev.vars` skopírovaným z example a vyplnenými dummy hodnotami/GENERATED secretmi).
2. Spustiť `npm run dev` na pozadí (port 8787).
3. Overiť API tok cez `curl`: admin cookie z `dev-session.mjs --uid <ADMIN_DISCORD_IDS>` → `POST /api/admin/players` pridá `Samo_Nozky` + friend Discord ID → friend cookie → `GET /api/me` vráti linked → `POST /api/ip` s `CF-Connecting-IP`? (wrangler dev nastaví vlastnú; použiť hlavičku `CF-Connecting-IP` v curl nebude override; jednoducho overiť, že sa uloží lokálna IP a `warning` sa správa podľa očakávania) → `POST /api/check` s `Bearer <PLUGIN_API_KEY>` vráti allow pre uloženú IP a `ip_mismatch` pre inú → neadmin cookie na `/api/admin/players` vráti 403.
4. Vizuálne overiť cez Playwright-core (dočasne nainštalovaný v `/tmp/opencode/tools`, `executablePath: /usr/bin/google-chrome`) proti `http://localhost:8787`: pre každú stránku `/`, `/app` (logged-out, linked), `/admin` (admin) urobiť screenshot 1440×1000 a 390×844, nastaviť cookie `medovnik_session` z `dev-session.mjs` cez `context.addCookies`; skontrolovať `console` errors a `pageerror`; porovnať so schválenými mockupmi (hlavne podnadpis hero je nový, žiadny overlap na mobile, tlačidlo „Aktualizovať IP“ funguje, toast „IP aktualizovaná“, admin add/edit/delete). Opraviť vizuálne/JS chyby a znovu spustiť.
5. Zastaviť dev server.

- [ ] **Step 4: Finálne príkazy**

Run: `cd site && npm run typecheck && npm test && npm run build` — Expected: PASS. Run: `cd mod && ./gradlew test build` — Expected: BUILD SUCCESSFUL. Skontrolovať `git status` (žiadne `.dev.vars`, `run/`, `build/`, `dist/`, `.wrangler/`).

- [ ] **Step 5: Commit**

```bash
git add site/scripts/dev-session.mjs site/.dev.vars.example README.md site/package.json
git commit -m "docs: add setup guide and local dev tooling"
```

---

## Self-Review (robustness check)

- **Coverage:** design §1–§17 → Task 1 (env, IP, session, config, git), Task 2 (OAuth, D1, me/ip), Task 3 (admin, check, CSRF), Task 4 (art, fonts, landing, headers), Task 5 (app/admin UI, stavy), Task 6 (mod config/messages/HTTP), Task 7 (mixin + build), Task 8 (README, helper, e2e). Non-goals ostávajú mimo rozsahu.
- **Failure modes:** každý riadok Review Focus má test v príslušnom tasku; mod-time network failure je v Task 6, UI chybové stavy v Task 5 a e2e v Task 8.
- **Type/name consistency:** `ipMatches`, `normalize*`, `readConfig`, `createApp`, `AppDeps`, `SessionUser`, `PlayerRow`/`PlayerDto`, `CheckService.check`, `Messages.*` sú použité rovnako v interfacoch aj krokoch.
- **Proportion:** plán definuje rozhodnutia a rozhrania; implementačné detaily ostávajú na implementátorovi. Ak sa počas implementácie ukáže, že `vitest-pool-workers` alebo Loom verzie treba upraviť, upraviť iba technický detail a poznamenať v commite/README, nie meniť kontrakt API.
