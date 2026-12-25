import {
  ApiError,
  api,
  bindLogout,
  createAvatar,
  createIcon,
  createPlayerHead,
  formatRelative,
} from "./common.js";

const CHECK_PATH = "M2 8h3v2h2v2h2V8h2V6h2V4h3v3h-2v2h-2v2H9v2H5v-2H3V9H2z";
const PLUS_PATH = "M6 2h4v4h4v4H10v4H6V10H2V6h4V2z";
const EDIT_PATH =
  "M4 17.2 15.5 5.7l2.8 2.8L6.8 20H4v-2.8ZM17 4.2l1.5-1.5 2.8 2.8L19.8 7 17 4.2Z";
const TRASH_PATH =
  "M9 3h6l1 2h4v2H4V5h4l1-2ZM6 9h12l-1 12H7L6 9Zm3 2v8h2v-8H9Zm4 0v8h2v-8h-2Z";

const MC_NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const DISCORD_ID_RE = /^\d{17,20}$/;
const IPV4_RE = /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/;

const INVALID_MC_NAME_MESSAGE =
  "Minecraft username must be 3–16 characters (letters, numbers, underscore).";
const INVALID_DISCORD_ID_MESSAGE =
  "Discord ID is the numeric account ID (17–20 digits), not a name with @.";
const INVALID_IP_MESSAGE = "That doesn't look like a valid IP address. Example: 85.248.12.34.";

const root = document.getElementById("admin-root");
const navActions = document.getElementById("nav-actions");

let viewToken = 0;
let currentMe = null;

function el(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function strong(text) {
  return el("strong", "", text);
}

function userName(user) {
  return (user && (user.displayName || user.username)) || "Admin";
}

function isValidIpv4(value) {
  if (!IPV4_RE.test(value)) return false;
  return value.split(".").every((part) => Number(part) <= 255);
}

function skeletonView(noteText) {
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
  const note = el("p", "loading-note", noteText);
  note.setAttribute("role", "status");
  wrap.appendChild(note);
  return wrap;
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

function setNavLogin() {
  navActions.replaceChildren();
  const link = el("a", "btn btn--small", "Sign in");
  link.href = "/auth/login?next=/admin";
  navActions.appendChild(link);
}

function setNavUser(me, { admin = false } = {}) {
  navActions.replaceChildren();
  if (admin) {
    const home = el("a", "nav__link", "Home");
    home.href = "/";
    navActions.appendChild(home);
  }
  const wrap = el("div", "nav__user");
  if (admin) wrap.appendChild(el("span", "badge-admin", "Admin"));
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
  root.replaceChildren(skeletonView("Loading admin…"));
}

function renderLoggedOut() {
  viewToken++;
  currentMe = null;
  setNavLogin();
  root.replaceChildren();
  const card = el("section", "state-card logged-out");
  card.appendChild(el("h1", "state-card__title", "Sign in as admin."));
  card.appendChild(
    el(
      "p",
      "state-card__text",
      "Admin is only available after signing in with Discord. You'll be brought back to admin afterwards.",
    ),
  );
  const cta = el("a", "btn", "Sign in with Discord");
  cta.href = "/auth/login?next=/admin";
  card.appendChild(cta);
  root.appendChild(card);
}

function renderForbidden(me) {
  viewToken++;
  currentMe = me;
  if (me && me.authenticated) setNavUser(me, { admin: false });
  else setNavLogin();
  root.replaceChildren();
  const card = el("section", "state-card logged-out");
  card.appendChild(el("h1", "state-card__title", "This page is for the admin only."));
  card.appendChild(
    el(
      "p",
      "state-card__text",
      "Sign in with the Discord account that has admin access.",
    ),
  );
  const home = el("a", "btn", "Back home");
  home.href = "/";
  card.appendChild(home);
  root.appendChild(card);
}

function renderLoadError() {
  viewToken++;
  navActions.replaceChildren();
  const alert = createAlert(
    "error",
    "Couldn't load admin. Please try again.",
    createAlertAction("Try again", () => window.location.reload()),
  );
  root.replaceChildren(alert);
}

function createTableHead() {
  const row = el("div", "player-row player-row--head");
  row.setAttribute("role", "row");
  for (const label of ["Player", "IP address", "Updated"]) {
    const cell = el("span", "", label);
    cell.setAttribute("role", "columnheader");
    row.appendChild(cell);
  }
  const actions = el("span");
  actions.setAttribute("role", "columnheader");
  actions.appendChild(el("span", "sr-only", "Actions"));
  row.appendChild(actions);
  return row;
}

function createEmptyState() {
  const empty = el("div", "empty");
  const bee = document.createElement("img");
  bee.className = "pix";
  bee.src = "/assets/art/bee.svg";
  bee.width = 58;
  bee.height = 46;
  bee.alt = "";
  bee.setAttribute("aria-hidden", "true");
  empty.appendChild(bee);
  const text = el("p");
  text.append(strong("No players yet."), " Add the first one using the form above.");
  empty.appendChild(text);
  return empty;
}

function createField({ id, name, label, optional = false, ...inputProps }) {
  const field = el("div", "field");
  const labelEl = el("label", "", label);
  labelEl.htmlFor = id;
  if (optional) {
    labelEl.append(" ", el("span", "field__optional", "(optional)"));
  }
  field.appendChild(labelEl);
  const input = document.createElement("input");
  input.type = "text";
  input.id = id;
  input.name = name;
  input.autocomplete = "off";
  input.spellcheck = false;
  if (inputProps.placeholder) input.placeholder = inputProps.placeholder;
  if (inputProps.inputMode) input.inputMode = inputProps.inputMode;
  if (inputProps.maxLength) input.maxLength = inputProps.maxLength;
  field.appendChild(input);
  return { field, input };
}

function renderAdmin(me) {
  viewToken++;
  currentMe = me;
  const token = viewToken;
  setNavUser(me, { admin: true });

  const head = el("div", "admin-head");
  const headText = el("div");
  headText.appendChild(el("h1", "h1", "Players"));
  headText.appendChild(
    el(
      "p",
      "",
      "Add a Discord account and Minecraft username pair. Medovník picks up the player's IP automatically the first time they sign in. You can overwrite it at any time.",
    ),
  );
  head.appendChild(headText);

  const panel = el("section", "panel-paper");
  panel.setAttribute("aria-labelledby", "add-title");
  const addTitle = el("h2", "add-form__title");
  addTitle.id = "add-title";
  addTitle.append(createIcon(PLUS_PATH), document.createTextNode("Add player"));
  panel.appendChild(addTitle);
  panel.appendChild(
    el(
      "p",
      "add-form__hint",
      "Minecraft username is what the player types when joining. Discord ID is the numeric account ID, not a name with @.",
    ),
  );

  const form = el("form", "add-form");
  form.id = "add-form";
  form.noValidate = true;
  form.setAttribute("novalidate", "");

  const mcField = createField({
    id: "mc-name",
    name: "mcName",
    label: "Minecraft Username",
    placeholder: "steve",
    maxLength: 16,
  });
  const discordField = createField({
    id: "discord-id",
    name: "discordId",
    label: "Discord ID",
    placeholder: "284917305612345678",
    inputMode: "numeric",
  });
  const ipField = createField({
    id: "ipv4",
    name: "ipv4",
    label: "IPv4",
    optional: true,
    placeholder: "85.248.12.34",
    inputMode: "decimal",
  });

  const submitBtn = el("button", "btn");
  submitBtn.type = "submit";
  const submitSpinner = el("span", "btn__spinner");
  submitSpinner.setAttribute("aria-hidden", "true");
  const submitLabel = el("span", "btn__label", "Add player");
  submitBtn.append(submitSpinner, createIcon(PLUS_PATH), submitLabel);

  form.append(mcField.field, discordField.field, ipField.field, submitBtn);
  panel.appendChild(form);

  const addError = el("p", "form-error");
  addError.id = "add-error";
  addError.setAttribute("role", "alert");
  panel.appendChild(addError);

  const addStatus = el("p", "form-success");
  addStatus.id = "add-status";
  addStatus.setAttribute("role", "status");
  addStatus.setAttribute("aria-live", "polite");
  panel.appendChild(addStatus);

  const help = el("details", "admin-help");
  help.appendChild(el("summary", "", "Where do I find the Discord ID?"));
  const helpText = el("p");
  helpText.append(
    "In Discord, open ",
    strong("Settings → Advanced"),
    " and enable ",
    strong("Developer Mode"),
    ". Then right-click the friend and choose ",
    strong("Copy User ID"),
    ". They can also send it to you themselves: their Medovník profile has a button to copy it.",
  );
  help.appendChild(helpText);
  panel.appendChild(help);

  const players = el("section", "players");
  players.setAttribute("aria-labelledby", "players-title");
  const playersHead = el("div", "players__head");
  const playersTitle = el("h2", "players__title");
  playersTitle.id = "players-title";
  playersTitle.append(document.createTextNode("Player list "));
  const playersCount = el("span", "players__count", "…");
  playersCount.id = "players-count";
  playersTitle.appendChild(playersCount);
  const playersHint = el("p", "players__hint", "Changes take effect immediately, with no server restart.");
  playersHint.id = "players-hint";
  playersHead.append(playersTitle, playersHint);
  players.appendChild(playersHead);

  const playersStatus = el("p", "players__status form-success");
  playersStatus.id = "players-status";
  playersStatus.setAttribute("role", "status");
  playersStatus.setAttribute("aria-live", "polite");
  players.appendChild(playersStatus);

  const playersBody = el("div", "players__table");
  playersBody.id = "players-body";
  playersBody.setAttribute("role", "table");
  playersBody.setAttribute("aria-label", "Linked players");
  playersBody.appendChild(createTableHead());
  playersBody.appendChild(el("p", "loading-note", "Loading players…"));
  players.appendChild(playersBody);

  root.replaceChildren(head, panel, players);

  function setPlayersStatus(message, tone = "success") {
    if (!playersStatus.isConnected) return;
    playersStatus.className = `players__status form-${tone}`;
    playersStatus.textContent = message;
  }

  function renderIpContent(cell, player) {
    cell.className = "player__ip";
    if (player.ipv4 && player.ipv6) {
      cell.append(document.createTextNode(player.ipv4), el("small", "", "+ IPv6"));
    } else if (player.ipv4) {
      cell.textContent = player.ipv4;
    } else if (player.ipv6) {
      cell.textContent = player.ipv6;
    } else {
      cell.className = "player__ip player__ip--empty";
      cell.textContent = "No IP yet";
    }
  }

  function createPlayerRow(player) {
    const row = el("div", "player-row");
    row.setAttribute("role", "row");

    const who = el("div", "player__who");
    who.setAttribute("role", "cell");
    who.appendChild(
      createPlayerHead(
        player.mcName,
        {
          id: player.discordId,
          displayName: player.mcName,
          avatarUrl: player.discordAvatarUrl,
          username: player.discordUsername ?? player.discordId,
        },
        "",
      ),
    );
    const whoText = el("div");
    whoText.appendChild(el("div", "player__nick", player.mcName));
    const discord = el("p", "player__discord");
    if (player.discordUsername) {
      discord.append(document.createTextNode(`@${player.discordUsername} `));
      discord.appendChild(el("span", "id", `· ${player.discordId}`));
    } else {
      discord.appendChild(el("span", "id", player.discordId ?? ""));
    }
    whoText.appendChild(discord);
    who.appendChild(whoText);
    row.appendChild(who);

    const ipCell = el("div", "player__ip");
    ipCell.setAttribute("role", "cell");
    renderIpContent(ipCell, player);
    row.appendChild(ipCell);

    const updated = el("div", "player__updated", formatRelative(player.ipUpdatedAt) || "—");
    updated.setAttribute("role", "cell");
    row.appendChild(updated);

    const actionsCell = el("div", "player__actions");
    actionsCell.setAttribute("role", "cell");
    row.appendChild(actionsCell);

    function showActions() {
      actionsCell.hidden = false;
      actionsCell.replaceChildren();
      const editBtn = el("button", "icon-btn");
      editBtn.type = "button";
      editBtn.setAttribute("aria-label", `Edit IP for ${player.mcName}`);
      editBtn.append(
        createIcon(EDIT_PATH, { viewBox: "0 0 24 24" }),
        document.createTextNode("Edit IP"),
      );
      editBtn.addEventListener("click", enterEdit);

      const deleteBtn = el("button", "icon-btn icon-btn--danger");
      deleteBtn.type = "button";
      deleteBtn.setAttribute("aria-label", `Remove player ${player.mcName}`);
      deleteBtn.append(
        createIcon(TRASH_PATH, { viewBox: "0 0 24 24" }),
        document.createTextNode("Remove"),
      );
      deleteBtn.addEventListener("click", enterDeleteConfirm);

      actionsCell.append(editBtn, deleteBtn);
    }

    function enterEdit() {
      if (token !== viewToken) return;
      const edit = el("div", "player__edit");
      const input = document.createElement("input");
      input.type = "text";
      input.inputMode = "decimal";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.value = player.ipv4 || "";
      input.placeholder = "85.248.12.34";
      input.setAttribute("aria-label", `New IPv4 address for ${player.mcName}`);

      const saveBtn = el("button", "icon-btn");
      saveBtn.type = "button";
      const saveLabel = el("span", "", "Save");
      saveBtn.append(createIcon(CHECK_PATH), saveLabel);
      const cancelBtn = el("button", "icon-btn", "Cancel");
      cancelBtn.type = "button";
      const errorEl = el("p", "form-error");
      errorEl.setAttribute("role", "alert");

      edit.append(input, saveBtn, cancelBtn, errorEl);
      ipCell.className = "player__ip";
      ipCell.replaceChildren(edit);
      actionsCell.hidden = true;
      input.focus();
      input.select();

      async function save() {
        if (saveBtn.disabled || token !== viewToken) return;
        errorEl.textContent = "";
        const raw = input.value.trim();
        const ipv4 = raw === "" ? null : raw;
        saveBtn.disabled = true;
        saveBtn.setAttribute("aria-busy", "true");
        saveLabel.textContent = "Saving…";
        try {
          await api(`/api/admin/players/${encodeURIComponent(player.mcName)}`, {
            method: "PATCH",
            body: { ipv4 },
          });
          if (token !== viewToken) return;
          await loadPlayers();
          if (token !== viewToken) return;
          setPlayersStatus(
            ipv4 === null
              ? `IP for ${player.mcName} cleared.`
              : `IP for ${player.mcName} saved.`,
          );
        } catch (err) {
          if (token !== viewToken) return;
          errorEl.textContent =
            err instanceof ApiError ? err.message : "Couldn't save the IP. Please try again.";
          saveBtn.disabled = false;
          saveBtn.setAttribute("aria-busy", "false");
          saveLabel.textContent = "Save";
        }
      }

      saveBtn.addEventListener("click", save);
      cancelBtn.addEventListener("click", () => {
        if (token === viewToken) loadPlayers();
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          save();
        } else if (event.key === "Escape") {
          event.preventDefault();
          if (token === viewToken) loadPlayers();
        }
      });
    }

    function enterDeleteConfirm() {
      if (token !== viewToken) return;
      const confirmWrap = el("div", "player__confirm");
      confirmWrap.appendChild(el("span", "player__confirm-text", "Remove this player?"));
      const confirmBtn = el("button", "icon-btn icon-btn--danger");
      confirmBtn.type = "button";
      confirmBtn.setAttribute("aria-label", `Confirm removing ${player.mcName}`);
      const confirmLabel = el("span", "", "Remove");
      confirmBtn.append(createIcon(TRASH_PATH, { viewBox: "0 0 24 24" }), confirmLabel);
      const cancelBtn = el("button", "icon-btn", "Cancel");
      cancelBtn.type = "button";
      confirmWrap.append(confirmBtn, cancelBtn);
      actionsCell.replaceChildren(confirmWrap);
      cancelBtn.focus();

      cancelBtn.addEventListener("click", () => {
        if (token === viewToken) showActions();
      });
      confirmBtn.addEventListener("click", async () => {
        if (confirmBtn.disabled || token !== viewToken) return;
        confirmBtn.disabled = true;
        confirmBtn.setAttribute("aria-busy", "true");
        confirmLabel.textContent = "Removing…";
        try {
          await api(`/api/admin/players/${encodeURIComponent(player.mcName)}`, {
            method: "DELETE",
            body: {},
          });
          if (token !== viewToken) return;
          await loadPlayers();
          if (token !== viewToken) return;
          setPlayersStatus(`Player ${player.mcName} removed.`);
        } catch (err) {
          if (token !== viewToken) return;
          setPlayersStatus(
            err instanceof ApiError ? err.message : "Couldn't remove the player. Please try again.",
            "error",
          );
          confirmBtn.disabled = false;
          confirmBtn.setAttribute("aria-busy", "false");
          confirmLabel.textContent = "Remove";
        }
      });
    }

    showActions();
    return row;
  }

  function renderPlayersError() {
    playersBody.replaceChildren(createTableHead());
    const box = el("div", "players__error");
    box.appendChild(el("p", "form-error", "Couldn't load players. Please try again."));
    const retry = el("button", "icon-btn", "Try again");
    retry.type = "button";
    retry.addEventListener("click", () => {
      if (token === viewToken) loadPlayers();
    });
    box.appendChild(retry);
    playersBody.appendChild(box);
  }

  async function loadPlayers() {
    if (token !== viewToken) return;
    playersBody.setAttribute("aria-busy", "true");
    let data;
    try {
      data = await api("/api/admin/players");
    } catch (err) {
      if (token !== viewToken) return;
      playersBody.setAttribute("aria-busy", "false");
      if (
        err instanceof ApiError &&
        (err.status === 401 || err.code === "unauthorized")
      ) {
        renderLoggedOut();
        return;
      }
      if (err instanceof ApiError && (err.status === 403 || err.code === "forbidden")) {
        renderForbidden(currentMe);
        return;
      }
      renderPlayersError();
      return;
    }
    if (token !== viewToken) return;
    playersBody.setAttribute("aria-busy", "false");
    const list = data && Array.isArray(data.players) ? data.players : [];
    playersCount.textContent = String(list.length);
    playersBody.replaceChildren();
    if (list.length === 0) {
      playersBody.appendChild(createEmptyState());
      return;
    }
    playersBody.appendChild(createTableHead());
    for (const player of list) playersBody.appendChild(createPlayerRow(player));
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (token !== viewToken) return;
    addError.textContent = "";
    addStatus.textContent = "";

    const mcName = mcField.input.value.trim();
    const discordId = discordField.input.value.trim();
    const ipv4Raw = ipField.input.value.trim();

    if (!MC_NAME_RE.test(mcName)) {
      addError.textContent = INVALID_MC_NAME_MESSAGE;
      mcField.input.focus();
      return;
    }
    if (!DISCORD_ID_RE.test(discordId)) {
      addError.textContent = INVALID_DISCORD_ID_MESSAGE;
      discordField.input.focus();
      return;
    }
    if (ipv4Raw !== "" && !isValidIpv4(ipv4Raw)) {
      addError.textContent = INVALID_IP_MESSAGE;
      ipField.input.focus();
      return;
    }

    submitBtn.disabled = true;
    submitBtn.setAttribute("aria-busy", "true");
    submitLabel.textContent = "Adding…";
    try {
      const body = { mcName, discordId };
      if (ipv4Raw !== "") body.ipv4 = ipv4Raw;
      const result = await api("/api/admin/players", { method: "POST", body });
      if (token !== viewToken) return;
      const addedNick = result && result.player && result.player.mcName
        ? result.player.mcName
        : mcName;
      form.reset();
      addStatus.textContent = `Player ${addedNick} added.`;
      mcField.input.focus();
      await loadPlayers();
    } catch (err) {
      if (token !== viewToken) return;
      addError.textContent =
        err instanceof ApiError ? err.message : "Couldn't add the player. Please try again.";
    } finally {
      if (token === viewToken) {
        submitBtn.disabled = false;
        submitBtn.setAttribute("aria-busy", "false");
        submitLabel.textContent = "Add player";
      }
    }
  });

  loadPlayers();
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
  if (!me || !me.authenticated) {
    renderLoggedOut();
    return;
  }
  if (!me.isAdmin) {
    renderForbidden(me);
    return;
  }
  renderAdmin(me);
}

bindLogout(document);
load();
