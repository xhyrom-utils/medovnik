import { api } from "./common.js";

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
    if (label) label.textContent = "Otvoriť môj profil";
    else primary.textContent = "Otvoriť môj profil";
  }

  const nav = document.querySelector('[data-cta="nav"]');
  if (nav) {
    nav.setAttribute("href", "/app");
    nav.textContent = "Môj profil";
  }
}

syncCtas();
