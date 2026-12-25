# Medovník — Discord ↔ IP vstup pre Fabric server

Dátum: 2026-12-25
Stav: schválené 2026-12-25 (s úpravou podnadpisu hero sekcie — bez formulácie „Prihlás sa Discordom, aktualizuj IP a môžeš hrať…“). Kontrola návrhu: bez blokujúcich otázok.

## 1. Zámer a prečo

Medovník je súkromný Minecraft server pre partiu kamarátov. Nie každý vlastní Minecraft, preto je vstup chránený vanilla whitelistom a IP whitelistom. Keď sa niekomu zmení IP adresa, admin musí ručne prepísať zoznam — presne to chceme odstrániť.

Cieľom je jednoduchý web, kde sa kamarát prihlási Discordom, jeho aktuálna IP sa uloží k jeho Minecraft nicku a server ho pri pripojení pustí bez akéhokoľvek zásahu admina. Admin iba vopred prepojí Discord účet s Minecraft nickom (tak si to vybral).

Server beží na **Minecraft 1.21.1 / Fabric**. Web beží na Cloudflare (Worker + D1 + statické assety). Herný server si výsledok overenia vypýta sám — žiadne nové porty ani prístup do panela hostingu.

## 2. Ciele, non-goals, anti-goals

**Ciele**

- Kamarát s už prepojeným účtom sa prihlási Discordom a jeho aktuálna IP sa uloží bez ďalšieho klikania (tlačidlo na manuálne obnovenie zostáva).
- Admin spravuje dvojice Discord ↔ Minecraft nick na webe: pridať, odobrať, prípadne ručne prepísať IP.
- Fabric mod pri logine overí nick + IP voči Workeru a pri zamietnutí vypíše zrozumiteľnú slovenskú správu s odkazom na web.
- Web je po slovensky, funguje na mobile aj počítači, je prístupný a vizuálne zapamätateľný: pixel-art medovníkové srdce, slovenský medovník, žiadny generický SaaS dashboard.
- Bez reálnych tajomstiev v repozitári; všetko sa konfiguruje cez Wrangler / `.dev.vars`.

**Non-goals (prvá verzia)**

- Verejný server, registrácie, platby, herné účty, recovery, 2FA nad rámec Discordu.
- Samoobslužné párovanie účtov (kód v hre / schvaľovanie žiadostí) — admin pridáva páry vopred.
- Discord bot, synchronizácia rolí, banovanie.
- Viac serverov naraz (návrh API a tabuľky to nezakazuje, ale UI je pre jeden server).
- Sledovanie hráčov, štatistiky, história IP, analytics.

**Anti-goals**

- Neukazovať cudzie IP; IP vidí iba jej majiteľ a admin.
- Nedôverovať nicku ani IP „len tak“ od neprihláseného používateľa.
- Nenahradiť vanilla whitelist; mod rieši iba IP vrstvu.
- Nenútiť hráčov inštalovať si čokoľvek do klienta.
- Nedávať adminovi ďalšiu ručnú prácu pri každej zmene IP.

## 3. Obmedzenia a fakty prostredia

- Cloudflare Worker nedokáže posielať raw TCP, preto nemôže volať RCON; hosting (Eternyx alebo iný panel) nemusí mať verejné API. Preto **pull model**: Fabric mod → HTTPS → Worker.
- Fabric 1.21.1, Java 21, Yarn mappings `1.21.1+build.3`, Fabric Loader. Mod je server-side only, hráčsky klient nepotrebuje nič.
- Discord OAuth2 Authorization Code flow, scope `identify`. Presná callback URL musí byť zaregistrovaná v Discord Developer Portale.
- Prehliadač môže Worker navštíviť cez IPv6 (dual-stack), kým Minecraft sa pripája cez IPv4. Preto ukladáme IPv4 aj IPv6.
- Repozitár zatiaľ nie je git; dokumenty sú v `docs/`, nie sú commitnuté.

## 4. Zvažované prístupy

1. **Ako prinútiť server rešpektovať IP**
   - *Pull cez Fabric mod (zvolené)*: mod sa pri logine opýta Workera. Žiadny port navyše, žiadne prístupy do panela, funguje na každom hostingu, ktorý dovolí nahrať mod.
   - *RCON / push z Workeru*: Worker nevie raw TCP; navyše by sme potrebovali RCON port a heslo. Zamietnuté.
   - *Synchronizácia súboru existujúceho IP whitelist modu cez SFTP*: vyžaduje SFTP prístupy v Cloudflare Workers a je krehké (formát súboru, reštarty). Zamietnuté.

2. **Úložisko**
   - *Cloudflare D1 (zvolené)*: relačná SQLite databáza zdarma; jednoduchý lookup podľa nicku, unikátne Discord ID, zoznam pre admina.
   - *KV*: na `/api/check` by potrebovalo druhý index `nick → discord_id` a ručné držanie konzistencie; zoznam hráčov pre admina je ťažkopádny. Zamietnuté.

3. **Prvé prepojenie Discord ↔ Minecraft nick** (rozhodnutie používateľa)
   - *Admin pridá dvojicu vopred (zvolené)*: najjednoduchšie a najbezpečnejšie. Admin v `/admin` zadá Minecraft nick + Discord ID; hráč sa potom prihlási a IP sa uloží sama.
   - *Samoobslužný kód v hre*: komfortnejšie pre hráča, ale mod musí riešiť príkazy a dočasné púšťanie neprepojených hráčov. Neskoršie rozšírenie.
   - *Schvaľovanie žiadostí na webe*: stredná cesta; zbytočná, keď admin aj tak pozná nicky. Neskoršie rozšírenie.

4. **Zachytenie IPv4**
   - *CF-Connecting-IP, ak je IPv4; inak IPv4 z `api4.ipify.org` odoslaná z prehliadača (zvolené)*: pokrýva dual-stack bez ďalšej DNS konfigurácie. IP od klienta sa používa iba pre jeho vlastný, prihlásený a adminom prepojený účet; nedá sa cez ňu získať cudzí prístup.
   - *Vlastná IPv4-only subdoména (A záznam bez AAAA)*: čistejšie, ale vyžaduje DNS zásah. Lookup URL je konfigurovateľná, takže sa dá neskôr prepnúť.

5. **Frontend**
   - *Statické multi-page HTML + ručne písané CSS + malý vanilla JS na Workers Assets (zvolené)*: rýchle, bez frameworku, plná kontrola nad pixel-art vizuálom, minimum závislostí.
   - *React/Vite SPA*: zbytočná váha pre tri stránky. Zamietnuté.

## 5. Architektúra

```
┌────────────────────┐   OAuth (prehliadač)   ┌──────────────────────────┐
│  Kamarát / Admin   │ ─────────────────────► │  Discord OAuth2          │
│  (web, mobil, PC)  │ ◄───────────────────── │  (scope: identify)       │
└─────────┬──────────┘                        └──────────────────────────┘
          │ HTTPS (session cookie)
          ▼
┌───────────────────────────────────────────────────────────────────────┐
│  Cloudflare Worker  „medovnik“                                        │
│  • statické stránky: / , /app , /admin                                │
│  • /auth/login , /auth/callback , /auth/logout                        │
│  • /api/me , /api/ip , /api/config                                    │
│  • /api/admin/players (session + admin)                               │
│  • /api/check (Bearer PLUGIN_API_KEY, pre Fabric mod)                 │
│  • D1: tabuľka players                                                │
└───────────────────────────────▲───────────────────────────────────────┘
                                │ HTTPS POST /api/check {mcName, ip}
                                │ Authorization: Bearer <PLUGIN_API_KEY>
┌───────────────────────────────┴───────────────────────────────────────┐
│  Fabric 1.21.1 server  „Medovník“                                     │
│  • vanilla whitelist (ostáva)                                         │
│  • mod medovnik-auth: mixin pred odoslaním login success           │
│    → allow / deny s dôvodom; deny = disconnect so slovenskou správou  │
└───────────────────────────────────────────────────────────────────────┘
```

Repozitár:

```
site/    Cloudflare Worker + statický web + migrácie + testy
mod/     Fabric 1.21.1 mod (Gradle, Yarn mappings, mixin)
docs/    táto špecifikácia a neskôr plán
README.md
```

## 6. Dáta a väzby

D1 migrácia `site/migrations/0001_init.sql`:

```sql
CREATE TABLE players (
  mc_name              TEXT PRIMARY KEY COLLATE NOCASE, -- zobrazovaný nick, porovnanie bez ohľadu na veľkosť písmen
  discord_id           TEXT NOT NULL UNIQUE,            -- Discord snowflake
  discord_username     TEXT,                            -- snapshot z posledného loginu
  discord_display_name TEXT,
  discord_avatar       TEXT,                            -- hash avatara z Discordu
  ipv4                 TEXT,                            -- kanonická dotted-quad, napr. 85.248.12.34
  ipv6                 TEXT,                            -- kanonická kompaktná IPv6 (ak ju Worker videl)
  ip_updated_at        TEXT,                            -- ISO 8601 UTC
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  last_login_at        TEXT
);
CREATE INDEX idx_players_discord_id ON players(discord_id);
```

- Minecraft nick: 3–16 znakov `[A-Za-z0-9_]` (Java nick), ukladá sa tak, ako ho admin zadal, porovnáva sa case-insensitive. Discord ID: `^\d{17,20}$`.
- Jeden nick = najviac jeden Discord; jeden Discord = najviac jeden nick. Konflikty vracajú 409 s konkrétnou slovenskou hláškou.
- Neznámy (neprepojený) Discord používateľ sa v DB neukladá; jeho session existuje len v podpísanej cookie.
- Pri každom Discord logine sa pre existujúci pár obnoví snapshot `discord_username`, `discord_display_name`, `discord_avatar`, `last_login_at`.

## 7. Toky

### 7.1 Admin pridá kamaráta

1. Admin otvorí `/admin`, prihlási sa Discordom (redirect späť na `/admin`).
2. Vyplní Minecraft nick, Discord ID a voliteľne IPv4. Odošle „Pridať hráča“.
3. Hráč sa objaví v zozname (bez IP alebo s ručne zadanou IP).
4. Discord ID si admin vypýta od kamaráta: neprepojený kamarát ho vidí na `/app` s tlačidlom „Skopírovať moje Discord ID“. Admin si ho môže pozrieť aj v Discorde (Vývojársky režim → Kopírovať ID používateľa). Pomôcka je priamo v adminovi.

### 7.2 Prvé prihlásenie kamaráta

1. Kamarát klikne „Prihlásiť cez Discord“ → Discord súhlas → `/auth/callback` → session cookie → redirect `/app`.
2. Ak ešte nie je prepojený: `/app` zobrazí stav „Tento Discord zatiaľ nie je prepojený“ + jeho Discord meno a ID na skopírovanie + inštrukciu poslať adminovi nick a ID. Tlačidlo „Skontrolovať znova“ (a návrat na tab) obnoví stav bez odhlásenia.
3. Keď ho admin pridá, `/app` ho už nájde. Automaticky spustí synchronizáciu IP (fetch IPv4 + `POST /api/ip`) a zobrazí uloženú IP + „Môžeš sa pripojiť“.

### 7.3 Zmena IP (bežný scenár)

1. Kamarát príde na web. Ak má platnú session, primárne CTA na domove sa zmení na „Otvoriť môj profil“; inak sa prihlási Discordom.
2. `/app` pri načítaní vždy automaticky synchronizuje IP (ak je účet prepojený). Tlačidlo „Aktualizovať IP“ spraví to isté manuálne.
3. Hotovo — admin nerobí nič.

### 7.4 Vstup do hry

1. Hráč sa pripojí. Po dokončení vanilla loginu (a vanilla whitelisti, ak je zapnutý) mod pred odoslaním `login success` zavolá `POST /api/check`.
2. Worker podľa `mcName` nájde hráča a porovná IP:
   - zhoda IPv4 alebo IPv6 (IPv6 v rámci `/64`) → `allow: true`;
   - neznámy nick → `not_linked`;
   - známy nick bez IP → `no_ip`;
   - nesúhlasná IP → `ip_mismatch`.
3. Pri zamietnutí mod odpojí hráča so slovenskou správou podľa dôvodu (obsahuje URL webu). Pri výpadku/chybe API záleží od `failOpen` v konfigurácii modu; predvolene `false` (radšej nepustiť nikoho než pustiť kohokoľvek) a správa „Overenie vstupu zlyhalo, skús o chvíľu znova.“
4. Každé rozhodnutie mod loguje (nick, IP, výsledok, dôvod).

## 8. API kontrakt

Všetky JSON odpovede majú `Cache-Control: no-store`. Chyby majú tvar `{ "error": "kod", "message": "slovenská hláška" }`.

| Metóda | Cesta | Ochrana | Vstup | Výstup |
|---|---|---|---|---|
| GET | `/auth/login?next=/app\|/admin` | — | — | 302 na Discord, nastaví `medovnik_oauth_state` (HttpOnly, 10 min) |
| GET | `/auth/callback` | state cookie | `code`, `state` | Overí state, vymení kód, načíta `/users/@me`, nastaví session, 302 na `next`; chyba → 302 `/app?auth_error=1` |
| POST | `/auth/logout` | session + same-origin | — | Zmaže session, `{ok:true}` |
| GET | `/api/me` | voliteľne session | — | `{authenticated, user?, isAdmin, linked?, config}` |
| POST | `/api/ip` | session + prepojený účet | `{ipv4?}` | `{ipv4, ipv6, ipUpdatedAt, warning?}` |
| GET | `/api/admin/players` | session + admin | — | `{players:[…]}` |
| POST | `/api/admin/players` | session + admin | `{mcName, discordId, ipv4?}` | 201 `{player}` / 400 / 409 |
| PATCH | `/api/admin/players/:mcName` | session + admin | `{ipv4: string\|null}` | 200 `{player}` |
| DELETE | `/api/admin/players/:mcName` | session + admin | — | 200 `{ok:true}` |
| POST | `/api/check` | `Authorization: Bearer <PLUGIN_API_KEY>` | `{mcName, ip}` | 200 `{allow, reason?, mcName?}`; 401/400 chyba |
| GET | `/api/config` | — | — | `{serverAddress, serverPort?, ipv4LookupUrl}` (žiadne tajomstvá) |

Detaily:

- `/api/me`: `user = {id, username, displayName, avatarUrl}`; `linked = {mcName, ipv4, ipv6, ipUpdatedAt, linkedAt}` alebo `null`; `config = {serverAddress, serverPort?, ipv4LookupUrl}`. `isAdmin` sa počíta z `ADMIN_DISCORD_IDS` pri každom requeste.
- `POST /api/ip`:
  - `observed = CF-Connecting-IP` normalizované. Ak je IPv4, uloží sa ono (autoritatívne) a `ipv4` z tela sa ignoruje. Ak je `observed` IPv6, uloží sa `ipv6` a `ipv4` z tela (ak je syntakticky validná). Ak `observed` chýba (lokálny vývoj), použije sa `ipv4` z tela.
  - Ak sa nová IPv4 nedá zistiť (napr. ipify zlyhalo alebo je blokované), **predchádzajúca uložená IPv4 sa nepremaže**; odpoveď obsahuje `warning: "ipv4_unknown"`. Rovnako sa nepremaže, ak by nová hodnota bola prázdna.
  - `ip_updated_at` sa mení, keď sa uloží nová hodnota (IPv4 alebo IPv6).
  - Ak nie je čo uložiť (len IPv6 pozorované a žiadna IPv4 z tela), uloží sa IPv6; UI upozorní, že IPv4 sa nepodarilo zistiť.
- `/api/check`: `mcName` trim + case-insensitive lookup. `ip` sa normalizuje (IPv4-mapped IPv6 → IPv4). Zhoda: IPv4 presná; IPv6 presná alebo rovnaký prvý `/64` prefix. `reason` je strojový kód, `message` nie je potrebná (mod má vlastné hlášky).
- Mutujúce `/api/*` (okrem `/api/check`) vyžadujú `Content-Type: application/json` a ak je prítomný `Origin`, musí sa rovnať originu requestu. Bez CORS hlavičiek.
- `/api/check` používa konštantné porovnanie Bearer tokenu (SHA-256 + timing-safe porovnanie). Chýbajúci/nesprávny token → 401 bez detailov.
- `GET /auth/logout` neexistuje (stav sa mení len POSTom).

## 9. Session a bezpečnosť

- Session cookie `medovnik_session`: hodnota `v1.<base64url(payload)>.<base64url(HMAC-SHA256)>`, payload `{uid, uname, name, avatar, iat, exp}`. Podpis `SESSION_SECRET` (min. 32 znakov). `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age` 30 dní, `Secure` iba ak `PUBLIC_URL` je `https`.
- Overenie: podpis, expirácia, tvar payloadu. Neplatná cookie = neprihlásený (žiadna 500).
- OAuth `state`: náhodný 32-bajtový hex v cookie `medovnik_oauth_state` spolu s `next` (iba `/app` alebo `/admin`). Callback porovná state, cookie zmaže. `next` sa nikdy neberie priamo z query bez validácie.
- Discord token sa nikdy neukladá; použije sa iba na `/users/@me` počas callbacku.
- CSRF: `SameSite=Lax` + JSON content-type + kontrola `Origin`. CSRF cez obyčajný HTML formulár neprejde.
- Hlavičky pre HTML: `Content-Security-Policy` (self, povolený `https://api4.ipify.org`, žiadne inline skripty okrem povolených; štýly self), `Referrer-Policy: strict-origin-when-cross-origin`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Permissions-Policy`. Admin stránky `noindex`. Ak Workers Assets nevedia hlavičky pre statické súbory, pridáme ich cez `_headers` alebo meta tagy + Worker route.
- Tajomstvá: `DISCORD_CLIENT_SECRET`, `SESSION_SECRET`, `PLUGIN_API_KEY` ako Wrangler secrets; `DISCORD_CLIENT_ID`, `ADMIN_DISCORD_IDS`, `PUBLIC_URL`, `MC_SERVER_ADDRESS`, `IPV4_LOOKUP_URL` ako vars. `.dev.vars` je v `.gitignore`, v repozitári je iba `.dev.vars.example`.
- Ak chýba povinná konfigurácia, Worker vráti 500 s logom `configuration error` (bez úniku hodnôt); `/api/config` funguje vždy.
- IP adresy sa nikdy nelogujú v Workeri (okrem prípadných chybových stavov bez IP); admin ich vidí iba cez autentifikované API.

## 10. IPv4 / IPv6 pravidlá

- Normalizácia:
  - IPv4: presne 4 oktety 0–255, bez leading zeros („01“ je neplatné), bez portu.
  - IPv4-mapped IPv6 `::ffff:a.b.c.d` → IPv4 `a.b.c.d`.
  - IPv6: rozšírenie `::`, voliteľne vložená IPv4, odstránenie zóny `%eth0`, výstup v kanonickom kompaktnom tvare (malé písmená, najdlhšia nula-run skrátená na `::`).
- Klient (prehliadač) pri synchronizácii:
  1. `GET /api/config` (alebo už v `/api/me`) → `ipv4LookupUrl`.
  2. `fetch(ipv4LookupUrl, {cache:"no-store", signal: AbortSignal.timeout(3500)})`; parsovanie `{ip}` alebo čistého textu. Offset: `api4.ipify.org?format=json` vracia `{ip:"..."}`.
  3. `POST /api/ip {ipv4: zistená alebo undefined}`. Aj keď lookup zlyhá, request sa odošle (Worker môže mať IPv4 z CF).
- Pripojenie hry: Fabric dá `InetSocketAddress.getAddress().getHostAddress()` (bez portu). Mod posiela IP tak, ako ju vidí; Worker normalizuje.
- IPv6 zhoda v rámci `/64`: odolná voči rotujúcim privacy adresám v domácej sieti. Ak by to niekto zneužil v rámci toho istého `/64`, stále platí, že účet je viazaný na konkrétny nick a vanilla whitelist.

## 11. Vizuálny návrh

**Myšlienka.** Slovenský medovník = medovníky: tmavé medové pečivo, biela kráľovská poleva, srdcia, škoricové a medové tóny. Nie český vrstvený medovník. Vizuál je „medovníkové srdce z jarmoku, ktoré sa ocitlo v pixelovom inventári“: jedno veľké ručne kreslené pixel-artové medovníkové srdce s polevou a baníckou pikou (pickaxe) ako hrdina, okolo neho tmavé ražné pozadie s medovým glow a jemným ditherom. Zvyšok stránky je disciplinovaný a funkčný.

**Paleta (tokeny).**

| Token | Hex | Použitie |
|---|---|---|
| `--dough-950` | `#1D0F0A` | hlavné tmavé pozadie |
| `--dough-900` | `#2A160E` | sekcie, navbar |
| `--dough-800` | `#3C2015` | tmavé panely, hover |
| `--crust-700` | `#6A3418` | tmavé akcenty, obrysy pixel artu |
| `--honey-500` | `#E89A2E` | primárne akcie, akcenty |
| `--honey-300` | `#FFC85C` | hover, highlight, čísla |
| `--icing-50` | `#FFF6E6` | svetlý text, karty, poleva |
| `--icing-200` | `#F0DDC0` | sekundárny text na tmavom |
| `--poppy-500` | `#C93B47` | chyby, zamietnutie, dôležité upozornenia |
| `--mint-400` | `#8FD3B0` | úspech, povolená IP, online |
| `--sky-400` | `#9DD4EF` | odkazy/info na tmavom (stužková modrá) |

Kontrast: text na tmavom je `--icing-50`/`--icing-200`; na honey gombíkoch tmavý `--dough-950` (kontrast > 7:1). Stavové farby sa nikdy neprenášajú iba farbou — vždy aj ikonou/textom.

**Typografia.**

- Display a nadpisy: **Pixelify Sans** 600–700 (self-hosted woff2, latin + latin-ext). Wordmark „Medovník“, H1/H2, čísla krokov, IP adresa v karte, tlačidlá môžu byť v Pixelify 600 pre herný charakter; dlhšie texty tlačidiel skontrolovať kvôli čitateľnosti, prípadne použiť Bricolage 700.
- Text a UI: **Bricolage Grotesque** 400–700, `font-variation-settings` jemne hravé; `font-variant-numeric: tabular-nums` pre IP a časové údaje.
- Mierka: H1 `clamp(3rem, 8.5vw, 6.75rem)` / line-height 0.95; H2 `clamp(2rem, 4.5vw, 3.25rem)`; H3 1.25rem; body 1.0625–1.1875rem / 1.6; malý text 0.875rem. Dĺžka riadku max 68ch.
- Žiadne all-caps nadpisy, žiadne dekoratívne „eyebrow“ štítky, žiadne serifové display fonty, žiadne „→“ na konci textov tlačidiel.

**Layout a kompozícia.**

- **Domov `/`** (desktop 12-stĺpcová mriežka, max 1240 px):
  - Horná lišta: pixel heart logo + „Medovník“ (vľavo); odkazy „Ako to funguje“, prihlásenie / avatar (vpravo). Bez hamburger menu, na mobile sa odkazy zmestia alebo sa skryje „Ako to funguje“ a ostane CTA.
  - Hero: vľavo text (H1 „Medovník si ťa zapamätá.“, podnadpis, CTA „Prihlásiť cez Discord“ + textový odkaz „Ako to funguje“, drobná poznámka o súkromí IP); vpravo veľké pixel-artové srdce s príveskom „IP povolená“ a včielkou. Srdce je najväčší a najvýraznejší prvok stránky.
  - Blokový medový prechod (pixelové kvapky) do svetlej sekcie „Ako to funguje“ na icingovom podklade. Jeden „receptový list“ s tromi krokmi (skutočná postupnosť, preto čísla 1–3), ikony pixel-art, medzi krokmi polevou „prešívané“ oddeľovače.
  - Tmavá sekcia „Časté otázky“ (4 položky, `<details>`): VPN, iná sieť, kto vidí IP, musím to robiť vždy? Bez card-gridu; oddelené linkami z medových bodiek.
  - Footer: malý wordmark, veta „Súkromný server pre našich.“, odkazy „Admin“ a „Prihlásiť sa“.
  - Wireframe:

```
┌────────────────────────────────────────────────────────────┐
│ ♥ Medovník                    Ako to funguje   [Prihlásiť] │
│                                                            │
│  Medovník si ťa               ┌────────────────────────┐   │
│  zapamätá.                    │   ██ pixel srdce ██    │   │
│  Súkromný Minecraft server    │   s polevou a pickou   │   │
│  našej partie...              │        [IP: ... ✓]     │   │
│  [Prihlásiť cez Discord]      └────────────────────────┘   │
│  Ako to funguje     IP vidíš len ty a admin.               │
├──────────── pixelové medové kvapky ────────────────────────┤
│  (icing sekcia)  Ako to funguje                            │
│  ┌─ receptový list ─────────────────────────────────────┐  │
│  │ ① Discord      ② IP sa uloží      ③ Pripoj sa       │  │
│  └──────────────────────────────────────────────────────┘  │
├────────────────────────────────────────────────────────────┤
│  Časté otázky (details)                                    │
│  Footer                                                    │
└────────────────────────────────────────────────────────────┘
```

- **Profil `/app`**: tmavé pozadie, vľavo nadpis + „vstupenka“ (icing karta s medovníkovým lemom): Minecraft nick, Discord meno, uložená IP veľkým písmom, „naposledy aktualizované“, primárne tlačidlo „Aktualizovať IP“, adresa servera s „Skopírovať adresu“. Vpravo menšie srdce (rovnaký art, iný výrez) a malá poznámka „IP vidíš len ty a admin“. Stavy:
  - načítavanie: skelet s textom „Prihlasujem…“;
  - neprihlásený: výzva na Discord login;
  - neprepojený: karta „Tento Discord zatiaľ nie je prepojený.“ + Discord meno, ID, tlačidlo „Skopírovať moje Discord ID“, postup pre admina, tlačidlo „Skontrolovať znova“;
  - prepojený: automatická synchronizácia; úspech = zelená pečiatka „Hotovo“ + IP; warning `ipv4_unknown` = jemný honey pásik s vysvetlením; chyba = poppy pásik s „Skúsiť znova“;
  - úspešná aktualizácia tlačidlom: pečiatka „IP aktualizovaná“ sa objaví s krátkym pixel confetti (reduced-motion: bez pohybu).
- **Admin `/admin`**: rovnaká lišta + odznak „Admin“. Nadpis „Hráči“, krátky popis. Karta s formulárom „Pridať hráča“ (Minecraft nick, Discord ID, voliteľná IPv4) a pomocník `<details>` „Ako zistiť Discord ID“. Zoznam hráčov: tabuľka na desktope / karty na mobile: nick + Discord (@handle alebo ID), IP, aktualizované, akcie „Upraviť IP“ (inline pole + Uložiť/Zrušiť) a „Odstrániť“ (dvojkrok „Naozaj? Odstrániť / Zrušiť“). Prázdny stav s návodom. Chybové hlášky pri formulári sú konkrétne (duplicita nicku, duplicity Discordu, neplatný formát). Neadmin vidí „Táto stránka je len pre admina.“ a odkaz domov.
- **404**: jednoduchá tmavá stránka s pixel včielkou a tlačidlom domov.

**Pixel art.**

- Všetky pixel-art obrázky sú vlastné, kreslené na mriežke a exportované ako statické SVG s `shape-rendering="crispEdges"` (žiadne rozmazané škálovanie, žiadne externé obrázky). Generator script v `site/scripts/` je zdroj pravdy pre srdce, včielku, ikony krokov a ďalšie drobnosti.
- Srdce: 41×39 mriežka (vrátane jedného prázdneho riadku pod špičkou); tmavý obrys, pečené medové telo s highlightmi, biela poleva ako obvod + vnútorný ornament (pixel pickaxe, bodky, malé červené bobuľky). Bez textu v SVG; prívesok „IP povolená“ je HTML nad obrázkom.
- Včielka: maličká 15×12, medové pruhy, biele krídla; na domove jemne poletuje okolo srdca (CSS animácia v `steps()`), rešpektuje `prefers-reduced-motion`.
- Ostatné ikony (Discord, refresh, copy, check, kôš, hodiny, pickaxe) sú malé pixelové SVG/ikonový font vlastnými `<svg>` symbolmi, jednotná 1px mriežka.
- Žiadne emoji ako náhrada ikon; žiadne generované „AI“ obrázky.

**Pohyb.**

- Pri načítaní domova jedna orchestrovaná sekvencia: srdce „dopadne“ po pixelových krokoch, včielka priletí, text sa objaví bez postupného fade každého bloku. Trvanie < 900 ms, `prefers-reduced-motion: reduce` vypína všetko.
- Hover/focus: hard offset tieň sa posunie (button „stlačenie“), žiadne plynulé tiene; focus ring viditeľný (`outline: 3px solid var(--sky-400)` s offsetom).
- Stavové zmeny v dashboarde odpovedajú na akciu (pečiatka, confetti).

**Prístupnosť.**

- Sémantické landmarky, `skip link`, jeden `h1` na stránku, viditeľný focus, `aria-live="polite"` pre stavové hlášky, `aria-busy` na tlačidlách počas requestu, kontrasty min. 4.5:1 pre text, 3:1 pre veľké prvky, klikacie plochy min. 44×44 px. Respektovať `prefers-reduced-motion`. `<details>` pre FAQ a pomocníka. Žiadne info iba farbou. Animované prvky sú `aria-hidden`.

**Kópia (sk).** Tykanie, krátke vety, aktívny rod. Tlačidlo a výsledok používajú rovnaký výraz: „Aktualizovať IP“ → „IP aktualizovaná“; „Skopírovať adresu“ → „Skopírované“. Chyby hovoria, čo sa stalo a čo urobiť. Príklady:
- H1: „Medovník si ťa zapamätá.“
- Podnadpis: „Súkromný Minecraft server našej partie. Keď sa ti zmení IP, už nemusíš písať adminovi — Medovník si ju zapamätá.“
- Neprepojený stav: „Tento Discord zatiaľ nie je prepojený. Pošli adminovi svoje Discord ID a Minecraft nick. Keď ťa pridá, klikni na Skontrolovať znova.“
- Zamietnutie v hre (`ip_mismatch`): „Tvoja IP sa nezhoduje s uloženou IP pre {nick}. Prihlás sa na {url} a aktualizuj si ju.“
- Zamietnutie `not_linked`: „Tento Minecraft nick nie je prepojený cez Medovník. Prihlás sa na {url}.“
- Zamietnutie `no_ip`: „Pre nick {nick} ešte nemáme uloženú IP. Prihlás sa na {url} a aktualizuj si ju.“

## 12. Fabric mod (`Medovnik Auth` / `medovnik-auth`)

- `fabric.mod.json`: id `medovnik_auth`, name `Medovnik Auth`, package `dev.xhyrom.medovnik.auth` (mixin `dev.xhyrom.medovnik.auth.mixin`), environment `server`, depends `fabricloader`, `minecraft ~1.21.1`, `java >=21`. Fabric API nie je nutné (mixin stačí); ak by bol potrebný, patrí do dependencies.
- Mixin `ServerLoginNetworkHandlerMixin` (Yarn 1.21.1+build.3):
  - `@Inject(method = "sendSuccessPacket", at = @At("HEAD"), cancellable = true)` s parametrom `GameProfile profile`.
  - V try/catch: `CheckService.check(profile.getName(), connection.getAddress())`. Ak `allow == false` (alebo chyba a `!failOpen`), `disconnect(Text.literal(message))` a `ci.cancel()`.
  - Beží na Netty vlákne loginu, nie na hlavnom serverovom vlákne; HTTP volanie je synchrónne s timeoutom (predvolene 2500 ms connect + 3500 ms request). Pri malom počte hráčov je blokovanie pri logine prijateľné.
  - `connection` je package-private v `ServerLoginNetworkHandler` (mixin `@Shadow`), adresa = `connection.getAddress().getAddress().getHostAddress()`; pre `InetSocketAddress` s unresolved prípadom ošetriť.
  - Poznámka pre implementátora: presný názov a signatúra metódy sa overia proti Yarn 1.21.1+build.3 po prvom Loom rune; `sendSuccessPacket` je private a je volaná z `tickVerify`/`tick` po úspešnom logine. Ak by v 1.21.1 chýbala, alternatíva je mixin na `PlayerManager#onPlayerConnect` pred pridaním hráča.
- Konfigurácia `config/medovnik-auth.json` (Gson, vytvorí sa s defaultmi pri prvom štarte):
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
  Ak `enabled=false`, mod iba loguje, že je vypnutý. Ak `apiUrl`/`apiKey` chýbajú, správanie podľa `failOpen` + jasný log.
- HTTP: `java.net.http.HttpClient`, `POST`, `Content-Type: application/json`, `Authorization: Bearer`, `Accept: application/json`. Telo `{"mcName":"...","ip":"..."}`. Odpoveď 200 parsovať cez Gson (`allow`, `reason`); 401/403 = chyba konfigurácie (log warning, fail policy); 5xx/timeout/neplatný JSON = `unavailable`. Nikdy nelogovať `apiKey`.
- Hlášky (Text.literal, prípadne červený prefix „Medovník“):
  - `not_linked`, `no_ip`, `ip_mismatch` podľa sekcie 11 s `{nick}` a `{url}` (bez trailing slash).
  - `unavailable`: „Overenie vstupu cez Medovník zlyhalo. Skús to o čo chvíľu znova, alebo sa ozvi adminovi.“
  - `disabled`: žiadny zásah.
- Normalizácia IP a porovnanie `/64` žijú výhradne vo Workeri; mod posiela adresu tak, ako ju vidí (`getHostAddress()`), a spolieha sa na rozhodnutie API. Testy: JUnit pre `Config`, výber hlášky (`Messages`), parsovanie odpovedí a HTTP klienta (`CheckService`) cez `com.sun.net.httpserver.HttpServer` z JDK (bez ďalšej závislosti) — allow, `not_linked`, `no_ip`, `ip_mismatch`, 401, 500, timeout, neplatný JSON, `failOpen` a hlavičky requestu. Finálny `./gradlew build` musí prejsť. Nasadenie: skopírovať `build/libs/medovnik-auth-<ver>.jar` do `mods/` na serveri, pridať config, reštartovať. Odporúčanie: pred nasadením odstrániť/disable pôvodný IP whitelist mod, aby nekolidoval; vanilla whitelist nechať zapnutý.

## 13. Konfigurácia a nasadenie

- `site/wrangler.jsonc`: D1 binding `DB`, assets `./public`, `compatibility_date`. Placeholder `database_id` pre lokálny vývoj; pri nasadení `wrangler d1 create medovnik-db` a prepísať.
- Vars: `PUBLIC_URL` (bez trailing slash), `DISCORD_CLIENT_ID`, `ADMIN_DISCORD_IDS` (čiarkou oddelené), `MC_SERVER_ADDRESS` (voliteľné; ak prázdne, UI adresu servera nezobrazí), `MC_SERVER_PORT` (voliteľné, predvolene 25565 a nezobrazuje sa, ak je default), `IPV4_LOOKUP_URL` (predvolene `https://api4.ipify.org?format=json`).
- Secrets: `DISCORD_CLIENT_SECRET`, `SESSION_SECRET`, `PLUGIN_API_KEY`.
- Discord Developer Portal: aplikácia, OAuth2 redirect `https://<doména>/auth/callback` (aj `http://localhost:8787/auth/callback` pre vývoj).
- Lokálne: `npm install`, `npm run db:migrate:local`, `npm run dev` → `http://localhost:8787`. Bez reálnych Discord credentials OAuth nefunguje; pre vývoj vizuálu a API testy slúžia testy a podpísaná dev session cookie (pomocný skript, nie produkčná route).
- Nasadenie: `wrangler d1 migrations apply medovnik-db --remote`, `wrangler secret put ...`, `wrangler deploy`. Custom doména podľa priania; `PUBLIC_URL` musí sedieť s redirect URI.
- README bude mať presný postup vrátane Discord ID, testovania s `curl` a inštalácie modu.

## 14. Chybové stavy a hraničné prípady

- Discord OAuth zrušený / neplatný state / výmena kódu zlyhá → redirect `/app?auth_error=1`, UI banner „Prihlásenie cez Discord sa nepodarilo dokončiť. Skús to znova.“
- Session expirovaná / poškodená → `/app` sa javí ako neprihlásený; žiadna chybová stránka.
- `ipify` nedostupné / blokované reklamovým blockerom → pošle sa `{}`; ak CF vidí IPv4, uloží sa; inak warning a predchádzajúca IPv4 ostáva.
- Hráč je prepojený, ale ešte nemá IP (admin ho pridal a ešte sa neprihlásil) → v hre `no_ip`, hláška ho pošle na web.
- Admin odoberie hráča počas jeho session → `/api/me` okamžite vráti `linked: null`; v hre `not_linked`.
- D1 výpadok → API vráti 500 `{error:"server_error"}`; mod podľa `failOpen`.
- Duplicitný nick (case-insensitive) alebo Discord ID → 409 s menom konfliktu.
- Discord avatar chýba → `avatarUrl: null`, UI použije pixelový default avatar.
- Dvojklik / opakované odoslanie formulára → tlačidlo sa počas requestu deaktivuje (`aria-busy`), admin create je idempotentne chránený 409.
- Server beží v offline režime (predpoklad, keďže nie všetci majú Minecraft): vanilla whitelist + náš mod sú jediná ochrana; bekend na to, že bez vanilla whitelistu sú nicky falšovateľné. README to zdôrazní.

## 15. Testovanie a overenie

**Worker/web (Vitest):**

- Unit: IPv4/IPv6 normalizácia (vrátane `::ffff:`, kompresia, zóna, neplatné tvary), `/64` zhoda, validácia nicku a Discord ID, session podpis/expirácia/tampering, konštantné porovnanie tokenu, výber `ipv4`/`ipv6` v `/api/ip`.
- Integračné (Hono `app.request` + D1 test DB, ideálne `@cloudflare/vitest-pool-workers`; fallback: izolovaný D1 cez Miniflare / `wrangler dev` + curl): OAuth login → callback (mockovaný Discord fetch) → cookie → `/api/me`; admin create/patch/delete + 401/403/409; `/api/ip` auto-sync a warning; `/api/check` allow / not_linked / no_ip / ip_mismatch / 401; CSRF kontrola; config.
- Build: `npm run typecheck`, `npm test`, `npm run build` (wrangler deploy --dry-run).
- Vizuál: lokálny `wrangler dev`, Playwright screenshoty landing/app/admin na 1440px a 390px, kontrola konzoly, kontrastu, focusu, reduced-motion. Ručný test OAuth nebude možný bez reálnych Discord údajov — bude označený v README ako krok na používateľa.

**Fabric mod:**

- `./gradlew test` (JUnit) a `./gradlew build`; skontrolovať, že mixin sa aplikuje (dev server `./gradlew runServer` aspoň po štarte alebo `build` bez chýb; EULA len lokálne, necommitovať svety).
- Overenie skutočného pripojenia hráča je manuálne na staging serveri (vyžaduje Minecraft klienta) — postup v README.

## 16. Otvorené veci pre nasadenie (nie pre vývoj)

- Doména / `PUBLIC_URL` a adresa servera `MC_SERVER_ADDRESS`.
- Reálne hodnoty Discord aplikácie, admin Discord ID, tajomstvá a D1 `database_id`.
- Či sa pôvodný IP whitelist mod odstráni (odporúčame áno) a či je zapnutý vanilla whitelist.
- Či hosting dovoľuje nahrať vlastný mod (predpoklad áno — Fabric server s vlastnými modmi).

## 17. Čo zostáva na implementátora

- Presné rozvrhnutie súborov v `site/` a `mod/`, štýlovanie do finálnej pixel-art podoby podľa sekcie 11, generovanie SVG artu.
- Výber a nastavenie testovacieho stacku pre Worker s D1 (vitest-pool-workers alebo ekvivalent) a ošetrenie prípadných Wrangler/Assets detailov (html_handling, hlavičky).
- Overenie mixin targetu vo Fabric 1.21.1 a prípadná alternatíva cez `PlayerManager#onPlayerConnect`.
- Pomocné skripty (dev session cookie, seed, generovanie artu) a README.
