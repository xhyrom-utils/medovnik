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
    '<rect width="340" height="76" fill="#1d0f0a"/>',
    '<rect x="3" y="3" width="334" height="70" fill="#2a160e" stroke="#1a0d08" stroke-width="6"/>',
    '<rect x="10" y="10" width="320" height="56" fill="none" stroke="#3c2015" stroke-width="2"/>',
    `<g transform="translate(22 24) scale(2.4)">${HEART_PIXELS}</g>`,
    '<text x="86" y="34" fill="#ffc85c" font-family="\'Courier New\', ui-monospace, monospace" font-size="15" font-weight="700" letter-spacing="1.5">MEDOVNÍK</text>',
    `<rect x="86" y="44" width="8" height="8" fill="${stateColor}"/>`,
    `<text x="102" y="54" fill="${stateColor}" font-family="'Courier New', ui-monospace, monospace" font-size="16" font-weight="700" letter-spacing="1">${escapeXml(detailText)}</text>`,
    "</svg>",
  ].join("");
}
