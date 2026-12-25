// Shared browser helpers: API client, clipboard, toast, relative time, avatars, logout.
// All API-provided strings are inserted through textContent / DOM properties only.

const DEFAULT_ERROR_MESSAGE = "Something went wrong. Please try again.";
const TOAST_DURATION_MS = 3200;
const AVATAR_TONES = ["mint", "sky", "poppy"];
const AVATAR_SIZE = 38;

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export async function api(path, { method = "GET", body, signal } = {}) {
  const headers = { Accept: "application/json" };
  const init = { method, credentials: "same-origin", headers };
  if (signal !== undefined) init.signal = signal;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await fetch(path, init);
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (!res.ok) {
    const code = json && typeof json === "object" && typeof json.error === "string" ? json.error : "http_error";
    const message =
      json && typeof json === "object" && typeof json.message === "string" && json.message
        ? json.message
        : DEFAULT_ERROR_MESSAGE;
    throw new ApiError(res.status, code, message);
  }
  return json;
}

export async function copyText(text) {
  const value = String(text ?? "");
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // Clipboard API unavailable or denied here (for example in an insecure context).
    }
  }
  const area = document.createElement("textarea");
  area.value = value;
  area.setAttribute("readonly", "");
  area.setAttribute("aria-hidden", "true");
  area.className = "copy-proxy";
  document.body.appendChild(area);
  area.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  } finally {
    area.remove();
  }
  if (!copied) throw new Error("Copy failed.");
}

let toastElement = null;
let toastTimer = 0;

export function toast(message, tone = "success") {
  if (toastElement) {
    clearTimeout(toastTimer);
    toastElement.remove();
    toastElement = null;
  }
  const safeTone = /^[a-z][a-z-]*$/.test(String(tone)) ? String(tone) : "success";
  const el = document.createElement("div");
  el.className = `toast toast--${safeTone}`;
  el.setAttribute("role", "status");
  el.textContent = String(message ?? "");
  document.body.appendChild(el);
  toastElement = el;
  toastTimer = setTimeout(() => {
    el.remove();
    if (toastElement === el) toastElement = null;
  }, TOAST_DURATION_MS);
}

const relativeFormatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function formatRelative(iso, nowMs = Date.now()) {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "";
  const diffSec = Math.round((then - nowMs) / 1000);
  if (Math.abs(diffSec) < 45) return "just now";
  const minutes = Math.round(diffSec / 60);
  if (Math.abs(minutes) < 60) return relativeFormatter.format(minutes, "minute");
  const hours = Math.round(diffSec / 3600);
  if (Math.abs(hours) < 24) return relativeFormatter.format(hours, "hour");
  const days = Math.round(diffSec / 86400);
  if (Math.abs(days) <= 14) return relativeFormatter.format(days, "day");
  return new Date(then).toLocaleDateString("en-GB");
}

function avatarInitial(user) {
  const name = String(user?.displayName || user?.username || "?").trim();
  const first = Array.from(name)[0];
  return (first || "?").toUpperCase();
}

function avatarTone(user) {
  const id = String(user?.id ?? "");
  const lastDigit = id.match(/\d$/) ? Number(id[id.length - 1]) : 0;
  return AVATAR_TONES[lastDigit % AVATAR_TONES.length];
}

function withExtra(base, extraClass) {
  const extra = typeof extraClass === "string" ? extraClass.trim() : "";
  return extra ? `${base} ${extra}` : base;
}

function initialAvatar(user, extraClass) {
  const span = document.createElement("span");
  span.className = withExtra(`avatar avatar--${avatarTone(user)}`, extraClass);
  span.setAttribute("aria-hidden", "true");
  span.textContent = avatarInitial(user);
  return span;
}

const SVG_NS = "http://www.w3.org/2000/svg";

export function createIcon(pathData, { viewBox = "0 0 16 16", className = "" } = {}) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("aria-hidden", "true");
  if (className) svg.setAttribute("class", className);
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", pathData);
  svg.appendChild(path);
  return svg;
}

export function createAvatar(user, extraClass = "") {
  const avatarUrl = user && typeof user.avatarUrl === "string" ? user.avatarUrl.trim() : "";
  if (!avatarUrl) return initialAvatar(user, extraClass);
  const img = document.createElement("img");
  img.className = withExtra("avatar avatar--img", extraClass);
  img.src = avatarUrl;
  img.alt = "";
  img.width = AVATAR_SIZE;
  img.height = AVATAR_SIZE;
  img.addEventListener(
    "error",
    () => {
      img.replaceWith(initialAvatar(user, extraClass));
    },
    { once: true },
  );
  return img;
}

const DEFAULT_PLAYER_HEAD = "/assets/head-default.svg";

/**
 * Minecraft skin head via the same-origin /api/avatar proxy. If the username has no premium
 * skin (or the lookup fails), fall back to a default Minecraft head instead of an initial.
 */
export function createPlayerHead(mcName, extraClass = "") {
  const name = typeof mcName === "string" ? mcName.trim() : "";
  const img = document.createElement("img");
  img.className = withExtra("avatar avatar--img avatar--head", extraClass);
  img.src = name ? `/api/avatar/${encodeURIComponent(name)}` : DEFAULT_PLAYER_HEAD;
  img.alt = "";
  img.width = 64;
  img.height = 64;
  if (name) {
    img.addEventListener(
      "error",
      () => {
        img.src = DEFAULT_PLAYER_HEAD;
      },
      { once: true },
    );
  }
  return img;
}

export function bindLogout(root = document) {
  root.addEventListener("click", async (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-logout]") : null;
    if (!target || !root.contains(target)) return;
    event.preventDefault();
    if (target.getAttribute("aria-busy") === "true") return;
    target.setAttribute("aria-busy", "true");
    try {
      await api("/auth/logout", { method: "POST", body: {} });
      location.href = "/";
    } catch {
      target.removeAttribute("aria-busy");
      toast("Sign out failed. Please try again.", "error");
    }
  });
}
