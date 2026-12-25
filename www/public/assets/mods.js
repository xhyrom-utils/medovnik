import { api, copyText, toast } from "./common.js";

const FALLBACK_ICON = "/assets/mods/default.svg";

function el(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createIcon(src, className) {
  const img = document.createElement("img");
  img.className = className;
  img.src = src || FALLBACK_ICON;
  img.alt = "";
  img.width = 48;
  img.height = 48;
  img.loading = "lazy";
  img.decoding = "async";
  img.addEventListener(
    "error",
    () => {
      if (!img.src.endsWith(FALLBACK_ICON)) img.src = FALLBACK_ICON;
    },
    { once: true },
  );
  return img;
}

function modCard(mod) {
  const item = el("li", "mod-card");
  const hasLink = typeof mod.url === "string" && mod.url.startsWith("https://");
  const link = el(hasLink ? "a" : "div", "mod-card__link");
  if (hasLink) {
    link.href = mod.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }

  const name = typeof mod.name === "string" && mod.name ? mod.name : "Unnamed mod";
  const description = typeof mod.description === "string" ? mod.description : "";
  link.appendChild(createIcon(typeof mod.icon === "string" ? mod.icon : "", "mod-card__icon"));

  const body = el("div", "mod-card__body");
  const nameRow = el("div", "mod-card__name-row");
  nameRow.appendChild(el("span", "mod-card__name", name));
  if (mod.custom === true) nameRow.appendChild(el("span", "mod-card__badge", "Custom"));
  body.appendChild(nameRow);
  if (description) body.appendChild(el("p", "mod-card__desc", description));
  link.appendChild(body);
  item.appendChild(link);

  const searchText = `${name} ${description}`.toLowerCase();
  item.dataset.search = searchText;
  return item;
}

function updatePackFacts(pack) {
  if (!pack || typeof pack !== "object") return;
  const version = typeof pack.version === "string" ? pack.version : "";
  const mc = typeof pack.minecraft === "string" ? pack.minecraft : "";
  const loader = typeof pack.fabricLoader === "string" ? pack.fabricLoader : "";
  const count = Number.isFinite(pack.modCount) ? String(pack.modCount) : "";

  const setText = (id, value) => {
    const node = document.getElementById(id);
    if (node && value) node.textContent = value;
  };
  setText("fact-version", version);
  setText("fact-mc", mc);
  setText("fact-loader", loader);
  setText("fact-mods", count);
  setText("card-mc", mc);
  setText("card-loader", loader ? `Fabric ${loader}` : "");
  setText("card-mods", count);
  setText("mod-count", count);
  if (typeof pack.name === "string" && pack.name) setText("pack-card-name", pack.name);

  const download = document.getElementById("pack-download");
  if (download && typeof pack.downloadUrl === "string") {
    download.href = pack.downloadUrl;
    if (typeof pack.downloadName === "string") download.setAttribute("download", pack.downloadName);
  }
  if (typeof pack.downloadName === "string") {
    setText("pack-card-file", pack.downloadName);
  }
}

function setupSearch(cards, total) {
  const input = document.getElementById("mod-search");
  const status = document.getElementById("mods-status");
  const empty = document.getElementById("mods-empty");
  if (!input || !status) return;

  const apply = () => {
    const raw = input.value.trim().toLowerCase();
    const terms = raw.split(/\s+/).filter(Boolean);
    let visible = 0;
    for (const card of cards) {
      const text = card.dataset.search || "";
      const match = terms.every((term) => text.includes(term));
      card.hidden = !match;
      if (match) visible += 1;
    }
    if (terms.length === 0) {
      status.textContent = `${total} mods in the pack`;
    } else if (visible === 0) {
      status.textContent = `No mods match “${input.value.trim()}”.`;
    } else {
      status.textContent = `Showing ${visible} of ${total} mods`;
    }
    if (empty) empty.hidden = true;
  };

  input.addEventListener("input", apply);
  apply();
}

async function loadMods() {
  const grid = document.getElementById("mods-grid");
  const status = document.getElementById("mods-status");
  if (!grid || !status) return;

  let data;
  try {
    data = await api("/assets/mods.json");
  } catch {
    status.textContent = "Couldn't load the mod list. Refresh to try again.";
    grid.setAttribute("aria-busy", "false");
    return;
  }

  const pack = data && typeof data.pack === "object" && data.pack !== null ? data.pack : null;
  const mods = data && Array.isArray(data.mods) ? data.mods : [];
  if (pack) updatePackFacts(pack);

  grid.replaceChildren();
  const cards = mods.map((mod) => {
    const card = modCard(mod);
    grid.appendChild(card);
    return card;
  });
  grid.setAttribute("aria-busy", "false");
  setupSearch(cards, mods.length);
}

function setupCopyButtons() {
  for (const button of document.querySelectorAll("[data-copy-target]")) {
    button.addEventListener("click", async () => {
      const target = document.getElementById(button.dataset.copyTarget || "");
      if (!target) return;
      await copyText(target.textContent || "");
      const original = button.textContent;
      button.textContent = "Copied";
      toast("Copied to clipboard", "success");
      window.setTimeout(() => {
        button.textContent = original;
      }, 1400);
    });
  }
}

loadMods();
setupCopyButtons();
