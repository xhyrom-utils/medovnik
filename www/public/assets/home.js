import { api } from "./common.js";
import { renderRoster } from "./players.js";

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

async function loadPlayers() {
  const list = document.getElementById("players-list");
  const pill = document.getElementById("server-pill");
  const pillText = document.getElementById("server-pill-text");
  if (!list || !pill || !pillText) return;

  const section = document.getElementById("players");
  let data;
  try {
    data = await api("/api/players");
  } catch {
    // Signed-out or non-linked visitors do not see the roster.
    return;
  }

  if (section) section.hidden = false;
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

  renderRoster(list, players, { emptyText: "No players linked yet." });
  list.setAttribute("aria-busy", "false");
}

syncCtas();
loadPlayers();
