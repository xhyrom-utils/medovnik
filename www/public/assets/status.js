import { api, copyText, toast } from "./common.js";
import { renderRoster } from "./players.js";

const REFRESH_MS = 30_000;
const DEFAULT_ADDRESS = "mc.medovnik.xhyrom.dev";

let serverAddress = DEFAULT_ADDRESS;
let serverPort = null;

function setText(id, text) {
  const node = document.getElementById(id);
  if (node) node.textContent = text;
}

function addressText() {
  return serverPort === null ? serverAddress : `${serverAddress}:${serverPort}`;
}

function clockText() {
  return new Date().toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function setPanelState(state, { tag, headline, sub }) {
  const panel = document.getElementById("status-panel");
  const updatedDot = document.getElementById("status-updated-dot");
  if (panel) {
    panel.dataset.state = state;
    panel.setAttribute("aria-busy", "false");
  }
  if (updatedDot) updatedDot.dataset.state = state;
  setText("status-panel-tag", tag);
  setText("status-headline", headline);
  setText("status-sub", sub);
}

async function loadConfig() {
  try {
    const cfg = await api("/api/config");
    if (cfg && typeof cfg.serverAddress === "string" && cfg.serverAddress.trim() !== "") {
      serverAddress = cfg.serverAddress.trim();
    }
    serverPort = cfg && typeof cfg.serverPort === "number" && cfg.serverPort > 0 ? cfg.serverPort : null;
  } catch {
    // Keep the production default if the config endpoint is unavailable.
  }
  setText("status-address", addressText());
  const copy = document.getElementById("copy-address");
  if (copy) copy.setAttribute("aria-label", `Copy server address ${addressText()}`);
}

async function loadStatus() {
  const updated = document.getElementById("status-updated");
  let data;
  try {
    data = await api("/api/status");
  } catch {
    setPanelState("error", {
      tag: "Unavailable",
      headline: "Status unavailable",
      sub: "Try refreshing in a moment.",
    });
    setText("status-players", "—");
    setText("status-version", "—");
    if (updated) updated.textContent = "Couldn't check the server.";
    return;
  }

  const online = data && data.online === true;
  const onlineCount = data && Number.isFinite(data.playersOnline) ? data.playersOnline : 0;
  const maxCount = data && Number.isFinite(data.playersMax) ? data.playersMax : 0;
  const version = data && typeof data.version === "string" && data.version ? data.version : "—";

  if (online) {
    setPanelState("online", {
      tag: "Online",
      headline: "Server is online",
      sub: `${onlineCount} of ${maxCount} players connected`,
    });
  } else {
    setPanelState("offline", {
      tag: "Offline",
      headline: "Server is offline",
      sub: "Check back in a bit.",
    });
  }
  setText("status-players", `${onlineCount} / ${maxCount}`);
  setText("status-version", version);
  setText("status-address", addressText());
  if (updated) updated.textContent = `Last checked at ${clockText()} · refreshes every 30s`;
}

async function loadVerifiedPlayers() {
  const section = document.getElementById("players");
  const list = document.getElementById("status-players-list");
  if (!section || !list) return;

  let data;
  try {
    data = await api("/api/players");
  } catch {
    // Signed-out or non-linked visitors do not see the roster.
    return;
  }
  if (!data || !Array.isArray(data.players)) return;

  renderRoster(list, data.players, { emptyText: "No players linked yet." });
  list.setAttribute("aria-busy", "false");
  section.hidden = false;
}

function setupAddressCopy() {
  const button = document.getElementById("copy-address");
  const label = document.getElementById("copy-address-label");
  if (!button || !label) return;

  button.addEventListener("click", async () => {
    const original = label.textContent;
    try {
      await copyText(addressText());
    } catch {
      toast("Couldn't copy the address — select it manually.", "error");
      return;
    }
    label.textContent = "Address copied";
    toast("Server address copied", "success");
    window.setTimeout(() => {
      label.textContent = original;
    }, 1500);
  });
}

function setupCopyButtons() {
  for (const button of document.querySelectorAll("[data-copy-target]")) {
    const original = button.textContent;
    button.addEventListener("click", async () => {
      const target = document.getElementById(button.dataset.copyTarget || "");
      if (!target) return;
      try {
        await copyText(target.textContent || "");
      } catch {
        toast("Couldn't copy — select the snippet manually.", "error");
        return;
      }
      button.textContent = "Copied";
      toast("Copied to clipboard", "success");
      window.setTimeout(() => {
        button.textContent = original;
      }, 1400);
    });
  }
}

async function init() {
  setupAddressCopy();
  setupCopyButtons();
  await loadConfig();
  loadVerifiedPlayers();
  await loadStatus();
  window.setInterval(loadStatus, REFRESH_MS);
}

init();
