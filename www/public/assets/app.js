import {
  api,
  bindLogout,
  copyText,
  createAvatar,
  createIcon,
  createPlayerHead,
  formatRelative,
  toast,
} from "./common.js";

const CHECK_PATH = "M2 8h3v2h2v2h2V8h2V6h2V4h3v3h-2v2h-2v2H9v2H5v-2H3V9H2z";
const REFRESH_PATH =
  "M20 12a8 8 0 0 0-13.7-5.6L4 8.7M4 4v5h5M4 12a8 8 0 0 0 13.7 5.6L20 15.3M20 20v-5h-5";
const COPY_PATH =
  "M8 2h9l5 5v11h-2V8.4L17.6 6H10v12H8V2Zm-4 6h8v14H4V8Zm2 2v10h4V10H6Z";
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

const AUTH_ERROR_MESSAGE = "Discord sign-in didn't finish. Please try again.";
const SYNC_ERROR_MESSAGE = "Couldn't update your IP. Please try again.";
const IPV4_UNKNOWN_MESSAGE =
  "We couldn't verify your IPv4 right now. Your previous address was kept — if you can't connect, turn off your VPN and click Update IP.";
const IPV4_MISSING_MESSAGE =
  "We couldn't detect your IPv4. Try turning off your VPN or switching networks, then update again.";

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
  return (user && (user.displayName || user.username)) || "Player";
}

function ipLabel(linked) {
  if (linked.ipv4) return "Stored IPv4 address";
  if (linked.ipv6) return "Stored IPv6 address";
  return "Stored IP address";
}

function displayIp(linked) {
  return linked.ipv4 || linked.ipv6 || "No IP yet";
}

function updatedLabel(iso) {
  return formatRelative(iso) || "not updated yet";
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
  const retry = el("a", "alert__action", "Try again");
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
  const link = el("a", "btn btn--small", "Sign in");
  link.href = href;
  navActions.appendChild(link);
}

function setNavUser(me) {
  navActions.replaceChildren();
  if (window.location.pathname !== "/") {
    const home = el("a", "nav__link", "Home");
    home.href = "/";
    navActions.appendChild(home);
  }
  const wrap = el("div", "nav__user");
  const chip = el("span", "user-chip");
  chip.appendChild(createAvatar(me.user || {}));
  chip.appendChild(el("span", "user-name", userName(me.user)));
  wrap.appendChild(chip);

  const logout = el("button", "btn btn--small btn--ghost-small", "Sign out");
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
  const note = el("p", "loading-note", "Loading your profile…");
  note.setAttribute("role", "status");
  wrap.appendChild(note);
  mountRoot(wrap);
}

function renderLoggedOut() {
  viewToken++;
  setNavLogin("/auth/login");
  const card = el("section", "state-card logged-out");
  card.appendChild(el("h1", "state-card__title", "This profile is for signed-in players."));
  card.appendChild(
    el(
      "p",
      "state-card__text",
      "Sign in with Discord and Medovník will remember your IP. You'll be brought back to your profile afterwards.",
    ),
  );
  const cta = el("a", "btn", "Sign in with Discord");
  cta.href = "/auth/login";
  card.appendChild(cta);
  mountRoot(card);
}

function renderLoadError() {
  viewToken++;
  navActions.replaceChildren();
  const alert = createAlert(
    "error",
    "Couldn't load your profile. Please try again.",
    createAlertAction("Try again", () => window.location.reload()),
  );
  mountRoot(alert);
}

function renderUnlinked(me) {
  viewToken++;
  const user = me.user || {};
  setNavUser(me);

  const card = el("section", "state-card unlinked");
  card.appendChild(el("h1", "state-card__title", "This Discord isn't linked yet."));
  card.appendChild(
    el(
      "p",
      "state-card__text",
      "Send the admin your Discord ID and Minecraft username. Once they add you, click Check again.",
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

  card.appendChild(el("span", "field-label", "Your Discord ID"));
  const idRow = el("div", "id-row");
  idRow.appendChild(el("code", "id-chip", user.id || ""));
  const copyBtn = el("button", "btn btn--small");
  copyBtn.type = "button";
  copyBtn.append(
    createIcon(COPY_PATH, { viewBox: "0 0 24 24" }),
    document.createTextNode("Copy my Discord ID"),
  );
  copyBtn.addEventListener("click", async () => {
    try {
      await copyText(user.id || "");
      toast("Discord ID copied");
    } catch {
      toast("Couldn't copy it. Select the ID and copy it manually.", "error");
    }
  });
  idRow.appendChild(copyBtn);
  card.appendChild(idRow);

  const steps = el("ol", "mini-steps");
  steps.append(
    el("li", "", "Send the admin your Minecraft username and the Discord ID above."),
    el("li", "", "Once the admin adds you, click Check again."),
  );
  card.appendChild(steps);

  const actions = el("div", "state-card__actions");
  const recheck = el("button", "btn");
  recheck.type = "button";
  const spinner = el("span", "btn__spinner");
  spinner.setAttribute("aria-hidden", "true");
  const label = el("span", "btn__label", "Check again");
  recheck.append(spinner, label);
  const token = viewToken;
  recheck.addEventListener("click", async () => {
    if (token !== viewToken || recheck.disabled) return;
    recheck.disabled = true;
    recheck.setAttribute("aria-busy", "true");
    label.textContent = "Checking…";
    let data;
    try {
      data = await api("/api/me");
    } catch {
      if (token !== viewToken) return;
      recheck.disabled = false;
      recheck.setAttribute("aria-busy", "false");
      label.textContent = "Check again";
      toast("Couldn't check your status. Please try again.", "error");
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
    toast("Nothing yet. Try again in a moment.", "info");
  });
  actions.appendChild(recheck);
  card.appendChild(actions);
  card.appendChild(el("p", "state-card__note", "Only you and the admin can see your IP."));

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
    document.createTextNode("IP saved."),
    document.createElement("br"),
    document.createTextNode("You can play."),
  );
  copy.appendChild(h1);
  copy.appendChild(
    el(
      "p",
      "profile-lead",
      "Every time you open your profile, we check your current IP. If it changes, just come back here and Medovník will remember it. The button below is your backup.",
    ),
  );

  const flash = el("div", "flash");
  flash.id = "flash";
  flash.setAttribute("role", "status");
  flash.setAttribute("aria-live", "polite");
  copy.appendChild(flash);

  const pass = el("section", "pass");
  pass.setAttribute("aria-label", "Your server pass");

  const top = el("div", "pass__top");
  const who = el("div", "pass__who");
  who.appendChild(createPlayerHead(linked.mcName, user, "pass__avatar"));
  const whoText = el("div");
  whoText.appendChild(el("span", "field-label", "Minecraft Username"));
  whoText.appendChild(el("p", "pass__nick", linked.mcName));
  const discord = el("p", "pass__discord");
  discord.append(document.createTextNode("Linked with Discord "));
  if (user.username) {
    discord.appendChild(el("span", "pass__discord-name", `@${user.username}`));
  } else {
    discord.appendChild(el("span", "discord-fallback", user.id || ""));
  }
  whoText.appendChild(discord);
  who.appendChild(whoText);
  top.appendChild(who);
  const status = el("span", "status");
  status.append(createIcon(CHECK_PATH), document.createTextNode("Linked"));
  top.appendChild(status);
  pass.appendChild(top);

  const perf = el("div", "pass__perf");
  perf.setAttribute("aria-hidden", "true");
  pass.appendChild(perf);

  const ipRow = el("div", "pass__ip-row");
  const ipBlock = el("div", "pass__ip-block");
  const ipLabelEl = el("span", "field-label", ipLabel(linked));
  ipBlock.appendChild(ipLabelEl);
  const ipEl = el("p", "pass__ip", displayIp(linked));
  ipBlock.appendChild(ipEl);
  const updatedEl = el("p", "pass__updated");
  updatedEl.append(document.createTextNode("Last updated "));
  const updatedStrong = el("strong", "", updatedLabel(linked.ipUpdatedAt));
  updatedEl.appendChild(updatedStrong);
  ipBlock.appendChild(updatedEl);
  ipRow.appendChild(ipBlock);

  const stamp = el("span", "stamp");
  stamp.hidden = true;
  stamp.setAttribute("aria-label", "Done!");
  stamp.appendChild(createIcon(CHECK_PATH));
  stamp.appendChild(document.createTextNode("Done!"));
  ipRow.appendChild(stamp);
  pass.appendChild(ipRow);

  const actions = el("div", "pass__actions");
  const syncBtn = el("button", "btn");
  syncBtn.type = "button";
  const spinner = el("span", "btn__spinner");
  spinner.setAttribute("aria-hidden", "true");
  const syncLabel = el("span", "btn__label", "Update IP");
  syncBtn.append(spinner, createIcon(REFRESH_PATH, { viewBox: "0 0 24 24", className: "i-stroke" }), syncLabel);
  actions.appendChild(syncBtn);
  pass.appendChild(actions);

  const config = me.config || {};
  if (typeof config.serverAddress === "string" && config.serverAddress.trim() !== "") {
    const serverAddress =
      config.serverAddress.trim() + (config.serverPort ? `:${config.serverPort}` : "");
    const server = el("div", "pass__server");
    server.appendChild(el("span", "field-label", "Server address"));
    server.appendChild(el("span", "server-address", serverAddress));
    const copyBtn = el("button", "btn btn--paper");
    copyBtn.type = "button";
    copyBtn.append(
      createIcon(COPY_PATH, { viewBox: "0 0 24 24" }),
      document.createTextNode("Copy address"),
    );
    copyBtn.addEventListener("click", async () => {
      try {
        await copyText(serverAddress);
        toast("Address copied");
      } catch {
        toast("Couldn't copy the address. Select it and copy it manually.", "error");
      }
    });
    server.appendChild(copyBtn);
    pass.appendChild(server);
  }

  const meta = el("div", "pass__meta");
  const syncNote = el("span", "sync");
  syncNote.append(createIcon(CHECK_PATH), document.createTextNode("Checked when you opened this page"));
  meta.append(syncNote, el("span", "", "Only you and the admin can see your IP."));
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
    el("span", "art-tag__label", "Pass ready"),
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
  note.append(pick, document.createTextNode("The server asks for your address automatically when you connect."));
  stage.appendChild(note);
  art.appendChild(stage);

  grid.append(copy, art);
  mountRoot(grid);

  function setBusy(busy) {
    syncBtn.disabled = busy;
    syncBtn.setAttribute("aria-busy", busy ? "true" : "false");
    syncLabel.textContent = busy ? "Updating…" : "Update IP";
  }

  function updateCard(state) {
    linked.ipv4 = state.ipv4 ?? null;
    linked.ipv6 = state.ipv6 ?? null;
    linked.ipUpdatedAt = state.ipUpdatedAt ?? null;
    ipLabelEl.textContent = ipLabel(linked);
    ipEl.textContent = displayIp(linked);
    updatedStrong.textContent = updatedLabel(linked.ipUpdatedAt);
  }

  function showStamp() {
    stamp.hidden = false;
  }

  async function syncIp({ manual }) {
    if (token !== viewToken) return;
    setBusy(true);
    pass.classList.remove("is-fresh");
    flash.replaceChildren(el("p", "loading-note", "Checking your current IP…"));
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
        showStamp();
        pass.classList.add("is-fresh");
        toast("IP updated");
        launchConfetti(pass);
        if (data.ipv4 == null && data.ipv6) {
          flash.replaceChildren(createAlert("warning", IPV4_MISSING_MESSAGE));
        } else {
          flash.replaceChildren();
        }
      } else {
        showStamp();
        if (data.ipv4 == null && data.ipv6) {
          flash.replaceChildren(createAlert("warning", IPV4_MISSING_MESSAGE));
        } else {
          flash.replaceChildren(el("p", "flash__status", "Your IP is updated. You can join the server now."));
        }
      }
    } catch {
      if (token !== viewToken) return;
      const retry = createAlertAction("Try again", () => {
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
