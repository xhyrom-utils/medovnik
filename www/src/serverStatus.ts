import { normalizeMcName } from "./validation";

const MCSTATUS_API = "https://api.mcstatus.io/v2/status/java/";
const USER_AGENT = "medovnik-www/1.0 (+https://medovnik.xhyrom.dev)";
const STATUS_CACHE_SECONDS = 60;

export interface ServerStatus {
  online: boolean;
  playersOnline: number;
  playersMax: number;
  version: string | null;
  sampleNames: string[];
}

export const OFFLINE_STATUS: ServerStatus = {
  online: false,
  playersOnline: 0,
  playersMax: 0,
  version: null,
  sampleNames: [],
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

function cleanMinecraftText(value: string): string {
  return value.replace(/§./g, "").trim();
}

function parseServerStatus(payload: unknown): ServerStatus {
  const root = asRecord(payload);
  if (root === null || root.online !== true) return OFFLINE_STATUS;

  const players = asRecord(root.players);
  const version = asRecord(root.version);
  const sample = new Set<string>();

  if (players !== null && Array.isArray(players.list)) {
    for (const entry of players.list) {
      const record = asRecord(entry);
      const rawName = record !== null && typeof record.name_clean === "string" ? record.name_clean : null;
      if (rawName === null) continue;
      const name = normalizeMcName(cleanMinecraftText(rawName));
      if (name !== null) sample.add(name.toLowerCase());
    }
  }

  const versionName =
    version !== null && typeof version.name_clean === "string"
      ? cleanMinecraftText(version.name_clean)
      : "";

  return {
    online: true,
    playersOnline: toCount(players?.online),
    playersMax: toCount(players?.max),
    version: versionName === "" ? null : versionName,
    sampleNames: [...sample],
  };
}

export async function fetchServerStatus(
  host: string,
  port: number | null,
  fetchImpl: typeof fetch,
): Promise<ServerStatus> {
  const target = new URL(`${MCSTATUS_API}${encodeURIComponent(host)}`);
  if (port !== null) target.searchParams.set("port", String(port));

  const res = await fetchImpl(target.toString(), {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    cf: { cacheEverything: true, cacheTtl: STATUS_CACHE_SECONDS },
  });
  if (!res.ok) return OFFLINE_STATUS;
  return parseServerStatus(await res.json());
}
