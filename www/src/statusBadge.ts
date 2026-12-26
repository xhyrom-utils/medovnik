import { PIXELIFY_LATIN_WOFF2_BASE64 } from "./pixelifyLatin";
import type { ServerStatus } from "./serverStatus";

const HEART_PIXELS = [
  '<rect x="2" y="0" width="2" height="1" fill="#2d140c"/>',
  '<rect x="7" y="0" width="2" height="1" fill="#2d140c"/>',
  '<rect x="1" y="1" width="1" height="1" fill="#2d140c"/>',
  '<rect x="2" y="1" width="2" height="1" fill="#ffc85c"/>',
  '<rect x="4" y="1" width="1" height="1" fill="#2d140c"/>',
  '<rect x="6" y="1" width="1" height="1" fill="#2d140c"/>',
  '<rect x="7" y="1" width="2" height="1" fill="#e89a2e"/>',
  '<rect x="9" y="1" width="1" height="1" fill="#2d140c"/>',
  '<rect x="0" y="2" width="1" height="1" fill="#2d140c"/>',
  '<rect x="1" y="2" width="2" height="1" fill="#ffc85c"/>',
  '<rect x="3" y="2" width="2" height="1" fill="#e89a2e"/>',
  '<rect x="5" y="2" width="1" height="1" fill="#2d140c"/>',
  '<rect x="6" y="2" width="4" height="1" fill="#e89a2e"/>',
  '<rect x="10" y="2" width="1" height="1" fill="#2d140c"/>',
  '<rect x="0" y="3" width="1" height="1" fill="#2d140c"/>',
  '<rect x="1" y="3" width="1" height="1" fill="#ffc85c"/>',
  '<rect x="2" y="3" width="8" height="1" fill="#e89a2e"/>',
  '<rect x="10" y="3" width="1" height="1" fill="#2d140c"/>',
  '<rect x="0" y="4" width="1" height="1" fill="#2d140c"/>',
  '<rect x="1" y="4" width="9" height="1" fill="#e89a2e"/>',
  '<rect x="10" y="4" width="1" height="1" fill="#2d140c"/>',
  '<rect x="1" y="5" width="1" height="1" fill="#2d140c"/>',
  '<rect x="2" y="5" width="7" height="1" fill="#e89a2e"/>',
  '<rect x="9" y="5" width="1" height="1" fill="#2d140c"/>',
  '<rect x="2" y="6" width="1" height="1" fill="#2d140c"/>',
  '<rect x="3" y="6" width="5" height="1" fill="#e89a2e"/>',
  '<rect x="8" y="6" width="1" height="1" fill="#2d140c"/>',
  '<rect x="3" y="7" width="1" height="1" fill="#2d140c"/>',
  '<rect x="4" y="7" width="3" height="1" fill="#e89a2e"/>',
  '<rect x="7" y="7" width="1" height="1" fill="#2d140c"/>',
  '<rect x="4" y="8" width="1" height="1" fill="#2d140c"/>',
  '<rect x="5" y="8" width="1" height="1" fill="#e89a2e"/>',
  '<rect x="6" y="8" width="1" height="1" fill="#2d140c"/>',
  '<rect x="5" y="9" width="1" height="1" fill="#2d140c"/>',
].join("");

// Keep in sync with the MiniMOTD config (line1 / line2 colours and text).
const MOTD_LINE1 = "Medovník";
const MOTD_LINE2 = "smp · chill";
const MOTD_FONT = "'Pixelify Sans', ui-monospace, monospace";

const MAX_BADGE_COUNT = 9999;

function badgeCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  return String(Math.min(Math.floor(value), MAX_BADGE_COUNT));
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function renderStatusBadge(
  status: Pick<ServerStatus, "online" | "playersOnline" | "playersMax">,
): string {
  const online = status.online === true;
  const onlineCount = badgeCount(status.playersOnline);
  const maxCount = badgeCount(status.playersMax);
  const stateText = online ? "ONLINE" : "OFFLINE";
  const detailText = online ? `${stateText} · ${onlineCount} / ${maxCount}` : stateText;
  const stateColor = online ? "#8fd3b0" : "#f08a90";
  const label = `Medovník server status: ${detailText}`;

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="340" height="76" viewBox="0 0 340 76" shape-rendering="crispEdges" role="img">',
    `<title>${escapeXml(label)}</title>`,
    "<defs>",
    `<style>@font-face{font-family:'Pixelify Sans';font-style:normal;font-weight:400 700;font-display:block;src:url(data:font/woff2;base64,${PIXELIFY_LATIN_WOFF2_BASE64}) format('woff2')}</style>`,
    '<linearGradient id="medovnik-motd-gradient" x1="0" y1="0" x2="1" y2="0">',
    '<stop offset="0" stop-color="#F3DBA2"/>',
    '<stop offset="1" stop-color="#D79C3E"/>',
    "</linearGradient>",
    "</defs>",
    '<rect width="340" height="76" fill="#1d0f0a"/>',
    '<rect x="3" y="3" width="334" height="70" fill="#2a160e" stroke="#1a0d08" stroke-width="6"/>',
    '<rect x="10" y="10" width="320" height="56" fill="none" stroke="#3c2015" stroke-width="2"/>',
    '<rect x="14" y="20" width="34" height="36" fill="#1a0d08"/>',
    '<rect x="16" y="22" width="30" height="32" fill="#3c2015"/>',
    `<g transform="translate(20 27) scale(2.2)">${HEART_PIXELS}</g>`,
    '<line x1="246" y1="18" x2="246" y2="58" stroke="#3c2015" stroke-width="2" stroke-dasharray="4 4"/>',
    `<text x="58" y="35" fill="#120906" font-family="${MOTD_FONT}" font-size="21" font-weight="700" letter-spacing="0.5">${escapeXml(MOTD_LINE1)}</text>`,
    `<text x="57" y="34" fill="url(#medovnik-motd-gradient)" font-family="${MOTD_FONT}" font-size="21" font-weight="700" letter-spacing="0.5">${escapeXml(MOTD_LINE1)}</text>`,
    `<text x="57" y="53" fill="#120906" font-family="${MOTD_FONT}" font-size="14" font-weight="700" letter-spacing="0.3">${escapeXml(MOTD_LINE2)}</text>`,
    `<text x="56" y="52" font-family="${MOTD_FONT}" font-size="14" font-weight="700" letter-spacing="0.3"><tspan fill="#E5BB6E">smp</tspan><tspan fill="#555555"> · </tspan><tspan fill="#8A8A8A">chill</tspan></text>`,
    `<text x="326" y="32" fill="${stateColor}" font-family="${MOTD_FONT}" font-size="12" font-weight="700" letter-spacing="0.8" text-anchor="end">${stateText}</text>`,
    `<text x="326" y="52" fill="#fff6e6" font-family="${MOTD_FONT}" font-size="14" font-weight="700" letter-spacing="0.5" text-anchor="end">${onlineCount} / ${maxCount}</text>`,
    "</svg>",
  ].join("");
}
