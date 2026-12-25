import {
  api,
  bindLogout,
  copyText,
  createAvatar,
  createIcon,
  formatRelative,
  toast,
} from "./common.js";

const CHECK_PATH = "M2 8h3v2h2v2h2V8h2V6h2V4h3v3h-2v2h-2v2H9v2H5v-2H3V9H2z";
const REFRESH_PATH =
  "M20 12a8 8 0 0 0-13.7-5.6L4 8.7M4 4v5h5M4 12a8 8 0 0 0 13.7 5.6L20 15.3M20 20v-5h-5";
const COPY_PATH =
  "M8 2h9l5 5v11h-2V8.4L17.6 6H10v12H8V2Zm-4 6h8v14H4V8Zm2 2v10h4V10H6Z";
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

const AUTH_ERROR_MESSAGE = "Prihlásenie cez Discord sa nedokončilo. Skús to znova.";
const SYNC_ERROR_MESSAGE = "IP sa nepodarilo aktualizovať. Skús to znova.";
const IPV4_UNKNOWN_MESSAGE =
  "IPv4 sa teraz nedala overiť. Zostala uložená predchádzajúca adresa — ak sa nevieš pripojiť, vypni VPN a klikni na Aktualizovať IP.";
const IPV4_MISSING_MESSAGE =
  "IPv4 sa nepodarilo zistiť. Skús vypnúť VPN alebo inú sieť a aktualizovať IP znova.";

const root = document.getElementById("app-root");
const navActions = document.getElementById("nav-actions");

let authError = new URLSearchParams(window.location.search).get("auth_error") === "1";
let viewToken = 0;

function el(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function userName(user) {
  return (user && (user.displayName || user.username)) || "Hráč";
}

function ipLabel(linked) {
  if (linked.ipv4) return "Uložená IPv4 adresa";
  if (linked.ipv6) return "Uložená IPv6 adresa";
  return "Uložená IP adresa";
}

function displayIp(linked) {
  return linked.ipv4 || linked.ipv6 || "Ešte bez IP";
}

function updatedLabel(iso) {
  return formatRelative(iso) || "zatiaľ neaktualizované";
}

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function createAlert(tone, message, action) {
  const alert = el("div", `alert alert--${tone}`);
  alert.setAttribute("role", tone === "error" ? "alert" : "status");
  alert.appendChild(el("span", "alert__text", message));
  if (action) alert.appendChild(action);
  return alert;
}

function createAlertAction(label, onClick) {
  const button = el("button", "alert__action", label);
  button.type = "button";
  button.addEventListener("click", onClick);
  return button;
}

function createAuthErrorBanner() {
  const retry = el("a", "alert__action", "Skúsiť znova");
  retry.href = "/auth/login";
  return createAlert("error", AUTH_ERROR_MESSAGE, retry);
}

function mountRoot(...nodes) {
  root.replaceChildren();
  if (authError) root.appendChild(createAuthErrorBanner());
  root.append(...nodes);
}

function setNavLogin(href) {
  navActions.replaceChildren();
  const link = el("a", "btn btn--small", "Prihlásiť sa");
  link.href = href;
  navActions.appendChild(link);
}

function setNavUser(me) {
  navActions.replaceChildren();
  if (window.location.pathname !== "/") {
    const home = el("a", "nav__link", "Domov");
    home.href = "/";
    navActions.appendChild(home);
  }
  const wrap = el("div", "nav__user");
  const chip = el("span", "user-chip");
  chip.appendChild(createAvatar(me.user || {}));
  chip.appendChild(el("span", "user-name", userName(me.user)));
  wrap.appendChild(chip);

  const logout = el("button", "btn btn--small btn--ghost-small", "Odhlásiť");
  logout.type = "button";
  logout.setAttribute("data-logout", "");
  wrap.appendChild(logout);
  navActions.appendChild(wrap);
}

function renderLoading() {
  viewToken++;
  navActions.replaceChildren();
  const wrap = el("div", "loading-view");
  wrap.setAttribute("aria-busy", "true");
  for (const className of [
    "skeleton skeleton--title",
    "skeleton skeleton--line",
    "skeleton skeleton--line skeleton--line--short",
    "skeleton skeleton--card",
  ]) {
    const block = el("span", className);
    block.setAttribute("aria-hidden", "true");
    wrap.appendChild(block);
  }
  const note = el("p", "loading-note", "Prihlasujem…");
  note.setAttribute("role", "status");
  wrap.appendChild(note);
  mountRoot(wrap);
}

function renderLoggedOut() {
  viewToken++;
  setNavLogin("/auth/login");
  const card = el("section", "state-card logged-out");
  card.appendChild(el("h1", "state-card__title", "Tento profil je len pre prihlásených."));
  card.appendChild(
    el(
      "p",
      "state-card__text",
      "Prihlás sa Discordom a Medovník si zapamätá tvoju IP. Po prihlásení sa vrátiš späť na svoj profil.",
    ),
  );
  const cta = el("a", "btn", "Prihlásiť cez Discord");
  cta.href = "/auth/login";
  card.appendChild(cta);
  mountRoot(card);
}

function renderLoadError() {
  viewToken++;
  navActions.replaceChildren();
  const alert = createAlert(
    "error",
    "Profil sa nepodarilo načítať. Skús to znova.",
    createAlertAction("Skúsiť znova", () => window.location.reload()),
  );
  mountRoot(alert);
}

function renderUnlinked(me) {
  viewToken++;
  const user = me.user || {};
  setNavUser(me);

  const card = el("section", "state-card unlinked");
  card.appendChild(el("h1", "state-card__title", "Tento Discord zatiaľ nie je prepojený."));
  card.appendChild(
    el(
      "p",
      "state-card__text",
      "Pošli adminovi svoje Discord ID a Minecraft nick. Keď ťa pridá, klikni na Skontrolovať znova.",
    ),
  );

  const who = el("div", "state-card__who");
  who.appendChild(createAvatar(user, "state-card__avatar"));
  const whoText = el("div");
  whoText.appendChild(el("p", "pass__nick", userName(user)));
  const handle = el("p", "pass__discord");
  if (user.username) {
    handle.appendChild(el("span", "pass__discord-name", `@${user.username}`));
  } else {
    handle.appendChild(el("span", "discord-fallback", user.id || ""));
  }
  whoText.appendChild(handle);
  who.appendChild(whoText);
  card.appendChild(who);

  card.appendChild(el("span", "field-label", "Tvoje Discord ID"));
  const idRow = el("div", "id-row");
  idRow.appendChild(el("code", "id-chip", user.id || ""));
  const copyBtn = el("button", "btn btn--small");
  copyBtn.type = "button";
  copyBtn.append(
    createIcon(COPY_PATH, { viewBox: "0 0 24 24" }),
    document.createTextNode("Skopírovať moje Discord ID"),
  );
  copyBtn.addEventListener("click", async () => {
    try {
      await copyText(user.id || "");
      toast("Discord ID skopírované");
    } catch {
      toast("Nepodarilo sa skopírovať. Označ ID ručne.", "error");
    }
  });
  idRow.appendChild(copyBtn);
  card.appendChild(idRow);

  const steps = el("ol", "mini-steps");
  steps.append(
    el("li", "", "Pošli adminovi svoj Minecraft nick a Discord ID vyššie."),
    el("li", "", "Keď ťa admin pridá, klikni na Skontrolovať znova."),
  );
  card.appendChild(steps);

  const actions = el("div", "state-card__actions");
  const recheck = el("button", "btn");
  recheck.type = "button";
  const spinner = el("span", "btn__spinner");
  spinner.setAttribute("aria-hidden", "true");
  const label = el("span", "btn__label", "Skontrolovať znova");
  recheck.append(spinner, label);
  const token = viewToken;
  recheck.addEventListener("click", async () => {
    if (token !== viewToken || recheck.disabled) return;
    recheck.disabled = true;
    recheck.setAttribute("aria-busy", "true");
    label.textContent = "Kontrolujem…";
    let data;
    try {
      data = await api("/api/me");
    } catch {
      if (token !== viewToken) return;
      recheck.disabled = false;
      recheck.setAttribute("aria-busy", "false");
      label.textContent = "Skontrolovať znova";
      toast("Nepodarilo sa skontrolovať stav. Skús to znova.", "error");
      return;
    }
    if (token !== viewToken) return;
    if (data && data.authenticated) authError = false;
    if (!data || !data.authenticated) {
      renderLoggedOut();
      return;
    }
    if (data.linked) {
      renderLinked(data);
      return;
    }
    renderUnlinked(data);
    toast("Zatiaľ nič. Skús to o chvíľu znova.", "info");
  });
  actions.appendChild(recheck);
  card.appendChild(actions);
  card.appendChild(el("p", "state-card__note", "IP vidíš len ty a admin."));

  mountRoot(card);
}

async function detectIpv4(url) {
  if (typeof url !== "string" || url.trim() === "") return undefined;
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(3500) });
    if (!res.ok) return undefined;
    const text = await res.text();
    let candidate = "";
    try {
      const data = JSON.parse(text);
      candidate = data && typeof data === "object" && typeof data.ip === "string" ? data.ip : "";
    } catch {
      candidate = text;
    }
    const value = candidate.trim();
    return IPV4_RE.test(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

function launchConfetti(container) {
  if (prefersReducedMotion()) return;
  const old = container.querySelector(".confetti");
  if (old) old.remove();
  const layer = el("div", "confetti");
  layer.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 10; i++) layer.appendChild(el("span", "confetti__bit"));
  container.appendChild(layer);
  window.setTimeout(() => layer.remove(), 1150);
}

function renderLinked(me) {
  viewToken++;
  const token = viewToken;
  const user = me.user || {};
  const linked = me.linked;
  setNavUser(me);

  const grid = el("div", "profile-grid");
  const copy = el("div", "profile-copy");

  const h1 = el("h1", "h1");
  h1.append(
    document.createTextNode("IP je uložená."),
    document.createElement("br"),
    document.createTextNode("Môžeš hrať."),
  );
  copy.appendChild(h1);
  copy.appendChild(
    el(
      "p",
      "profile-lead",
      "Pri každom otvorení profilu skontrolujeme tvoju aktuálnu IP. Keď sa zmení, stačí prísť sem a Medovník si ju zapamätá. Tlačidlo nižšie je poistka.",
    ),
  );

  const flash = el("div", "flash");
  flash.id = "flash";
  flash.setAttribute("role", "status");
  flash.setAttribute("aria-live", "polite");
  copy.appendChild(flash);

  const pass = el("section", "pass");
  pass.setAttribute("aria-label", "Tvoja vstupenka na server");

  const top = el("div", "pass__top");
  const who = el("div", "pass__who");
  who.appendChild(createAvatar(user, "pass__avatar"));
  const whoText = el("div");
  whoText.appendChild(el("span", "field-label", "Minecraft nick"));
  whoText.appendChild(el("p", "pass__nick", linked.mcName));
  const discord = el("p", "pass__discord");
  discord.append(document.createTextNode("Prepojené s Discordom "));
  if (user.username) {
    discord.appendChild(el("span", "pass__discord-name", `@${user.username}`));
  } else {
    discord.appendChild(el("span", "discord-fallback", user.id || ""));
  }
  whoText.appendChild(discord);
  who.appendChild(whoText);
  top.appendChild(who);
  const status = el("span", "status");
  status.append(createIcon(CHECK_PATH), document.createTextNode("Prepojené"));
  top.appendChild(status);
  pass.appendChild(top);

  const perf = el("div", "pass__perf");
  perf.setAttribute("aria-hidden", "true");
  pass.appendChild(perf);

  const ipRow = el("div", "pass__ip-row");
  const ipBlock = el("div");
  const ipLabelEl = el("span", "field-label", ipLabel(linked));
  ipBlock.appendChild(ipLabelEl);
  const ipEl = el("p", "pass__ip", displayIp(linked));
  ipBlock.appendChild(ipEl);
  const updatedEl = el("p", "pass__updated");
  updatedEl.append(document.createTextNode("Naposledy aktualizované "));
  const updatedStrong = el("strong", "", updatedLabel(linked.ipUpdatedAt));
  updatedEl.appendChild(updatedStrong);
  ipBlock.appendChild(updatedEl);
  ipRow.appendChild(ipBlock);

  const stamp = el("span", "stamp");
  stamp.hidden = true;
  stamp.setAttribute("aria-label", "Hotovo");
  stamp.appendChild(createIcon(CHECK_PATH));
  const stampText = document.createTextNode("Hotovo!");
  stamp.appendChild(stampText);
  ipRow.appendChild(stamp);
  pass.appendChild(ipRow);

  const actions = el("div", "pass__actions");
  const syncBtn = el("button", "btn");
  syncBtn.type = "button";
  const spinner = el("span", "btn__spinner");
  spinner.setAttribute("aria-hidden", "true");
  const syncLabel = el("span", "btn__label", "Aktualizovať IP");
  syncBtn.append(spinner, createIcon(REFRESH_PATH, { viewBox: "0 0 24 24", className: "i-stroke" }), syncLabel);
  actions.appendChild(syncBtn);
  pass.appendChild(actions);

  const config = me.config || {};
  if (typeof config.serverAddress === "string" && config.serverAddress.trim() !== "") {
    const serverAddress =
      config.serverAddress.trim() + (config.serverPort ? `:${config.serverPort}` : "");
    const server = el("div", "pass__server");
    server.appendChild(el("span", "field-label", "Adresa servera"));
    server.appendChild(el("span", "server-address", serverAddress));
    const copyBtn = el("button", "btn btn--paper");
    copyBtn.type = "button";
    copyBtn.append(
      createIcon(COPY_PATH, { viewBox: "0 0 24 24" }),
      document.createTextNode("Skopírovať adresu"),
    );
    copyBtn.addEventListener("click", async () => {
      try {
        await copyText(serverAddress);
        toast("Adresa skopírovaná");
      } catch {
        toast("Nepodarilo sa skopírovať adresu. Označ ju ručne.", "error");
      }
    });
    server.appendChild(copyBtn);
    pass.appendChild(server);
  }

  const meta = el("div", "pass__meta");
  const syncNote = el("span", "sync");
  syncNote.append(createIcon(CHECK_PATH), document.createTextNode("Overené pri otvorení stránky"));
  meta.append(syncNote, el("span", "", "IP vidíš len ty a admin."));
  pass.appendChild(meta);
  copy.appendChild(pass);

  const art = el("div", "profile-art");
  art.setAttribute("aria-hidden", "true");
  const stage = el("div", "art-stage");
  for (let i = 1; i <= 3; i++) stage.appendChild(el("span", `art-spark art-spark--${i}`));
  stage.appendChild(el("div", "art-shadow"));
  const heart = el("img", "art-heart");
  heart.src = "/assets/art/heart-small.svg";
  heart.width = 410;
  heart.height = 390;
  heart.alt = "";
  stage.appendChild(heart);
  const bee = el("img", "art-bee pix");
  bee.src = "/assets/art/bee.svg";
  bee.width = 96;
  bee.height = 75;
  bee.alt = "";
  stage.appendChild(bee);
  const tag = el("div", "art-tag art-tag--ready");
  const tagCheck = el("span", "art-tag__check");
  tagCheck.appendChild(createIcon(CHECK_PATH));
  tag.appendChild(tagCheck);
  const tagText = el("span");
  tagText.append(
    el("span", "art-tag__label", "Vstup pripravený"),
    el("span", "art-tag__value", linked.mcName),
  );
  tag.appendChild(tagText);
  stage.appendChild(tag);
  const note = el("div", "art-note");
  const pick = el("img", "pix");
  pick.src = "/assets/art/icon-pick.svg";
  pick.width = 28;
  pick.height = 28;
  pick.alt = "";
  note.append(pick, document.createTextNode("Server si adresu vypýta sám, keď sa pripojíš."));
  stage.appendChild(note);
  art.appendChild(stage);

  grid.append(copy, art);
  mountRoot(grid);

  function setBusy(busy) {
    syncBtn.disabled = busy;
    syncBtn.setAttribute("aria-busy", busy ? "true" : "false");
    syncLabel.textContent = busy ? "Aktualizujem…" : "Aktualizovať IP";
  }

  function updateCard(state) {
    linked.ipv4 = state.ipv4 ?? null;
    linked.ipv6 = state.ipv6 ?? null;
    linked.ipUpdatedAt = state.ipUpdatedAt ?? null;
    ipLabelEl.textContent = ipLabel(linked);
    ipEl.textContent = displayIp(linked);
    updatedStrong.textContent = updatedLabel(linked.ipUpdatedAt);
  }

  function showStamp(text) {
    stampText.nodeValue = text;
    stamp.setAttribute("aria-label", text);
    stamp.hidden = false;
  }

  async function syncIp({ manual }) {
    if (token !== viewToken) return;
    setBusy(true);
    pass.classList.remove("is-fresh");
    flash.replaceChildren(el("p", "loading-note", "Zisťujem aktuálnu IP…"));
    try {
      const ipv4 = await detectIpv4(config.ipv4LookupUrl);
      if (token !== viewToken) return;
      const result = await api("/api/ip", { method: "POST", body: { ipv4 } });
      if (token !== viewToken) return;
      const data = result || {};
      updateCard({
        ipv4: data.ipv4 ?? null,
        ipv6: data.ipv6 ?? null,
        ipUpdatedAt: data.ipUpdatedAt ?? null,
      });

      if (data.warning === "ipv4_unknown") {
        flash.replaceChildren(createAlert("warning", IPV4_UNKNOWN_MESSAGE));
        return;
      }

      if (manual) {
        showStamp("IP aktualizovaná");
        pass.classList.add("is-fresh");
        toast("IP aktualizovaná");
        launchConfetti(pass);
        if (data.ipv4 == null && data.ipv6) {
          flash.replaceChildren(createAlert("warning", IPV4_MISSING_MESSAGE));
        } else {
          flash.replaceChildren();
        }
      } else {
        showStamp("Hotovo!");
        if (data.ipv4 == null && data.ipv6) {
          flash.replaceChildren(createAlert("warning", IPV4_MISSING_MESSAGE));
        } else {
          flash.replaceChildren(el("p", "flash__status", "IP je aktuálna."));
        }
      }
    } catch {
      if (token !== viewToken) return;
      const retry = createAlertAction("Skúsiť znova", () => {
        if (token === viewToken) syncIp({ manual: true });
      });
      flash.replaceChildren(createAlert("error", SYNC_ERROR_MESSAGE, retry));
    } finally {
      if (token === viewToken) setBusy(false);
    }
  }

  syncBtn.addEventListener("click", () => syncIp({ manual: true }));
  syncIp({ manual: false });
}

function route(me) {
  if (!me || !me.authenticated) {
    renderLoggedOut();
    return;
  }
  if (me.linked) {
    renderLinked(me);
    return;
  }
  renderUnlinked(me);
}

async function load() {
  renderLoading();
  let me;
  try {
    me = await api("/api/me");
  } catch {
    renderLoadError();
    return;
  }
  if (me && me.authenticated) authError = false;
  route(me);
}

bindLogout(document);
load();
