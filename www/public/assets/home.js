import { api, createPlayerHead } from "./common.js";

async function syncCtas() {
  let me;
  try {
    me = await api("/api/me");
  } catch {
    return; // Keep the default logged-out CTAs.
  }
  if (!me || me.authenticated !== true) return;

  const primary = document.querySelector('[data-cta="primary"]');
  if (primary) {
    primary.setAttribute("href", "/app");
    const label = primary.querySelector("[data-cta-label]");
    if (label) label.textContent = "Open my profile";
    else primary.textContent = "Open my profile";
  }

  const nav = document.querySelector('[data-cta="nav"]');
  if (nav) {
    nav.setAttribute("href", "/app");
    nav.textContent = "My profile";
  }
}

function el(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function playerRow(player) {
  const row = el("li", `roster__player ${player.online ? "is-online" : "is-offline"}`);
  const name = typeof player.mcName === "string" ? player.mcName : "";
  row.appendChild(
    createPlayerHead(name, { id: name, displayName: name, avatarUrl: null }, "roster__avatar"),
  );
  row.appendChild(el("span", "roster__name", name));
  const state = el("span", "roster__state");
  const dot = el("span", "roster__dot");
  dot.setAttribute("aria-hidden", "true");
  state.append(dot, document.createTextNode(player.online ? "Online" : "Offline"));
  row.appendChild(state);
  return row;
}

async function loadPlayers() {
  const list = document.getElementById("players-list");
  const pill = document.getElementById("server-pill");
  const pillText = document.getElementById("server-pill-text");
  if (!list || !pill || !pillText) return;

  let data;
  try {
    data = await api("/api/players");
  } catch {
    pill.dataset.state = "error";
    pillText.textContent = "Status unavailable";
    list.replaceChildren(el("li", "roster__empty", "Couldn't load players. Refresh to try again."));
    list.setAttribute("aria-busy", "false");
    return;
  }

  const status = data && typeof data.status === "object" && data.status !== null ? data.status : {};
  const players = data && Array.isArray(data.players) ? data.players : [];
  const online = status.online === true;
  pill.dataset.state = online ? "online" : "offline";
  if (online) {
    const count = Number.isFinite(status.playersOnline) ? status.playersOnline : 0;
    const max = Number.isFinite(status.playersMax) ? status.playersMax : 0;
    pillText.textContent = `Server online · ${count} / ${max} players`;
  } else {
    pillText.textContent = "Server offline";
  }

  list.replaceChildren();
  if (players.length === 0) {
    list.appendChild(el("li", "roster__empty", "No players linked yet."));
  } else {
    for (const player of players) list.appendChild(playerRow(player));
  }
  list.setAttribute("aria-busy", "false");
}

syncCtas();
loadPlayers();
