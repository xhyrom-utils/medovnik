import { createPlayerHead } from "./common.js";

const DEFAULT_RENDER = "/assets/head-default.svg";

function el(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatLinkedAt(value) {
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  if (!Number.isFinite(time)) return "—";
  return new Date(time).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function discordLabel(player) {
  const username =
    typeof player?.discordUsername === "string" ? player.discordUsername.trim() : "";
  const display =
    typeof player?.discordDisplayName === "string" ? player.discordDisplayName.trim() : "";
  if (display && username && display.toLowerCase() !== username.toLowerCase()) {
    return `${display} (@${username})`;
  }
  if (username) return `@${username}`;
  if (display) return display;
  return "Not available";
}

let dialog = null;
let dialogNodes = null;
let activeOpener = null;

function ensureDialog() {
  if (dialog !== null) return dialogNodes;

  dialog = document.createElement("dialog");
  dialog.className = "player-dialog";
  dialog.dataset.state = "offline";
  dialog.setAttribute("aria-labelledby", "player-card-name");

  const card = el("div", "player-card");
  const close = el("button", "player-card__close", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Close player card");
  card.appendChild(close);

  const art = el("div", "player-card__art");
  const render = document.createElement("img");
  render.className = "player-card__render";
  render.alt = "";
  render.width = 200;
  render.height = 480;
  render.decoding = "async";
  art.appendChild(render);
  card.appendChild(art);

  const info = el("div", "player-card__info");
  info.appendChild(el("p", "player-card__eyebrow", "Player card"));
  const name = el("h2", "player-card__name");
  name.id = "player-card-name";
  info.appendChild(name);

  const state = el("p", "player-card__state");
  const stateDot = el("span", "player-card__state-dot");
  stateDot.setAttribute("aria-hidden", "true");
  const stateText = document.createTextNode("Offline");
  state.append(stateDot, stateText);
  info.appendChild(state);

  const facts = el("dl", "player-card__facts");
  const discordRow = el("div");
  discordRow.appendChild(el("dt", "", "Discord"));
  const discord = el("dd");
  discordRow.appendChild(discord);
  facts.appendChild(discordRow);

  const linkedRow = el("div");
  linkedRow.appendChild(el("dt", "", "Linked since"));
  const linked = el("dd");
  linkedRow.appendChild(linked);
  facts.appendChild(linkedRow);
  info.appendChild(facts);

  card.appendChild(info);
  dialog.appendChild(card);
  document.body.appendChild(dialog);

  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => {
    activeOpener?.focus?.();
    activeOpener = null;
  });

  dialogNodes = { render, name, stateText, discord, linked };
  return dialogNodes;
}

export function openPlayerCard(player, opener = null) {
  const nodes = ensureDialog();
  const name = typeof player?.mcName === "string" && player.mcName.trim() ? player.mcName.trim() : "Player";
  const online = player?.online === true;

  dialog.dataset.state = online ? "online" : "offline";
  nodes.name.textContent = name;
  nodes.stateText.textContent = online ? "Online now" : "Offline";
  nodes.discord.textContent = discordLabel(player);
  nodes.linked.textContent = formatLinkedAt(player?.linkedAt);

  nodes.render.onerror = () => {
    nodes.render.onerror = null;
    nodes.render.src = DEFAULT_RENDER;
  };
  nodes.render.src = `/api/player-render/${encodeURIComponent(name)}`;

  activeOpener = opener;
  if (typeof dialog.showModal === "function") {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.setAttribute("open", "");
  }
}

export function createRosterItem(player) {
  const name = typeof player?.mcName === "string" ? player.mcName : "";
  const online = player?.online === true;

  const item = el("li", "roster__item");
  const button = el("button", `roster__player ${online ? "is-online" : "is-offline"}`);
  button.type = "button";
  button.setAttribute("aria-label", `Open player card for ${name || "player"}`);
  button.appendChild(createPlayerHead(name, "roster__avatar"));
  button.appendChild(el("span", "roster__name", name));

  const state = el("span", "roster__state");
  const dot = el("span", "roster__dot");
  dot.setAttribute("aria-hidden", "true");
  state.append(dot, document.createTextNode(online ? "Online" : "Offline"));
  button.appendChild(state);

  const arrow = el("span", "roster__arrow", "›");
  arrow.setAttribute("aria-hidden", "true");
  button.appendChild(arrow);

  button.addEventListener("click", () => openPlayerCard(player, button));
  item.appendChild(button);
  return item;
}

export function renderRoster(list, players, { emptyText = "No players linked yet." } = {}) {
  list.replaceChildren();
  if (!Array.isArray(players) || players.length === 0) {
    list.appendChild(el("li", "roster__empty", emptyText));
    return;
  }
  for (const player of players) list.appendChild(createRosterItem(player));
}
