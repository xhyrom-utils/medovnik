export type NormalizedIp = { kind: "ipv4" | "ipv6"; value: string };

const IPV4_RE = /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/;
const HEXTET_RE = /^[0-9a-f]{1,4}$/;

export function normalizeIpv4(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (!IPV4_RE.test(value)) return null;
  for (const part of value.split(".")) {
    if (Number(part) > 255) return null;
  }
  return value;
}

function parseIpv6Groups(input: unknown): number[] | null {
  if (typeof input !== "string") return null;
  let value = input.trim();
  if (value.startsWith("[") && value.endsWith("]")) {
    value = value.slice(1, -1).trim();
  }
  const zoneIndex = value.indexOf("%");
  if (zoneIndex !== -1) value = value.slice(0, zoneIndex);
  if (value === "") return null;
  value = value.toLowerCase();

  if (value.includes(".")) {
    const lastColon = value.lastIndexOf(":");
    if (lastColon === -1) return null;
    const ipv4 = normalizeIpv4(value.slice(lastColon + 1));
    if (ipv4 === null) return null;
    const octets = ipv4.split(".").map(Number);
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    value = `${value.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const compressed = value.split("::");
  if (compressed.length > 2) return null;
  const hasCompression = compressed.length === 2;
  const leftPart = compressed[0] === "" ? [] : compressed[0].split(":");
  const rightPart = hasCompression
    ? compressed[1] === ""
      ? []
      : compressed[1].split(":")
    : [];

  const rawGroups = hasCompression ? [...leftPart, ...rightPart] : leftPart;
  if (hasCompression ? rawGroups.length > 7 : rawGroups.length !== 8) return null;

  const groups: number[] = [];
  for (const group of rawGroups) {
    if (!HEXTET_RE.test(group)) return null;
    groups.push(Number.parseInt(group, 16));
  }

  if (!hasCompression) return groups;

  const missing = 8 - groups.length;
  return [
    ...groups.slice(0, leftPart.length),
    ...new Array<number>(missing).fill(0),
    ...groups.slice(leftPart.length),
  ];
}

function formatIpv6(groups: number[]): string {
  let bestStart = -1;
  let bestLength = 0;
  let currentStart = -1;
  let currentLength = 0;

  for (let i = 0; i < groups.length; i++) {
    if (groups[i] === 0) {
      if (currentStart === -1) currentStart = i;
      currentLength++;
      if (currentLength > bestLength) {
        bestStart = currentStart;
        bestLength = currentLength;
      }
    } else {
      currentStart = -1;
      currentLength = 0;
    }
  }

  const hextets = groups.map((group) => group.toString(16));
  if (bestLength < 2) return hextets.join(":");

  const left = hextets.slice(0, bestStart).join(":");
  const right = hextets.slice(bestStart + bestLength).join(":");
  return `${left}::${right}`;
}

export function normalizeIpv6(input: unknown): string | null {
  const groups = parseIpv6Groups(input);
  return groups === null ? null : formatIpv6(groups);
}

export function normalizeIp(input: unknown): NormalizedIp | null {
  const ipv4 = normalizeIpv4(input);
  if (ipv4 !== null) return { kind: "ipv4", value: ipv4 };

  const groups = parseIpv6Groups(input);
  if (groups === null) return null;

  const isIpv4Mapped =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff;
  if (isIpv4Mapped) {
    const value = [
      groups[6] >> 8,
      groups[6] & 0xff,
      groups[7] >> 8,
      groups[7] & 0xff,
    ].join(".");
    return { kind: "ipv4", value };
  }

  return { kind: "ipv6", value: formatIpv6(groups) };
}

export function ipv6Prefix64(ipv6: string): string {
  const groups = parseIpv6Groups(ipv6);
  if (groups === null) return "";
  return `${groups
    .slice(0, 4)
    .map((group) => group.toString(16))
    .join(":")}::`;
}

export function ipMatches(
  stored: { ipv4: string | null; ipv6: string | null },
  connecting: string,
): boolean {
  const normalized = normalizeIp(connecting);
  if (normalized === null) return false;

  if (normalized.kind === "ipv4") {
    return stored.ipv4 !== null && stored.ipv4 === normalized.value;
  }

  if (stored.ipv6 === null) return false;
  const storedPrefix = ipv6Prefix64(stored.ipv6);
  if (storedPrefix === "") return false;
  return storedPrefix === ipv6Prefix64(normalized.value);
}
