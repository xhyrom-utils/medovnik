export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  PUBLIC_URL: string;
  DISCORD_CLIENT_ID: string;
  DISCORD_CLIENT_SECRET: string;
  SESSION_SECRET: string;
  PLUGIN_API_KEY: string;
  ADMIN_DISCORD_IDS?: string;
  MC_SERVER_ADDRESS?: string;
  MC_SERVER_PORT?: string;
  IPV4_LOOKUP_URL?: string;
}

export interface AppConfig {
  publicUrl: string;
  discordClientId: string;
  discordClientSecret: string;
  sessionSecret: string;
  pluginApiKey: string;
  adminIds: string[];
  mcServerAddress: string | null;
  mcServerPort: number | null;
  ipv4LookupUrl: string;
}

export interface PublicConfig {
  serverAddress: string | null;
  serverPort: number | null;
  ipv4LookupUrl: string;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

export const DEFAULT_IPV4_LOOKUP_URL = "https://api4.ipify.org?format=json";
const SESSION_SECRET_MIN_LENGTH = 32;
const PLUGIN_API_KEY_MIN_LENGTH = 16;
const INVALID_PORT = Symbol("invalid-port");

function trimString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function requireString(value: unknown, name: string): string {
  const result = trimString(value);
  if (result === "") throw new ConfigError(`Missing required configuration: ${name}.`);
  return result;
}

function isPlaceholderSecret(value: string): boolean {
  const lower = value.toLowerCase();
  return lower.startsWith("replace-with-") || lower.startsWith("replace_with_");
}

function rejectPlaceholderSecret(value: string, name: string, example: string): void {
  if (isPlaceholderSecret(value)) {
    throw new ConfigError(
      `${name} contains an example placeholder value. Generate a real secret (e.g. ${example}).`,
    );
  }
}

function parseServerPort(raw: unknown): number | null | typeof INVALID_PORT {
  const value = trimString(raw);
  if (value === "") return null;
  if (!/^\d+$/.test(value)) return INVALID_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return INVALID_PORT;
  return port === 25565 ? null : port;
}

export function readConfig(env: Env): AppConfig {
  const publicUrl = requireString(env.PUBLIC_URL, "PUBLIC_URL").replace(/\/+$/, "");
  if (publicUrl === "") throw new ConfigError("Missing required configuration: PUBLIC_URL.");
  const discordClientId = requireString(env.DISCORD_CLIENT_ID, "DISCORD_CLIENT_ID");
  const discordClientSecret = requireString(env.DISCORD_CLIENT_SECRET, "DISCORD_CLIENT_SECRET");

  const sessionSecret = requireString(env.SESSION_SECRET, "SESSION_SECRET");
  rejectPlaceholderSecret(sessionSecret, "SESSION_SECRET", "openssl rand -hex 32");
  if (sessionSecret.length < SESSION_SECRET_MIN_LENGTH) {
    throw new ConfigError(`SESSION_SECRET must be at least ${SESSION_SECRET_MIN_LENGTH} characters.`);
  }

  const pluginApiKey = requireString(env.PLUGIN_API_KEY, "PLUGIN_API_KEY");
  rejectPlaceholderSecret(pluginApiKey, "PLUGIN_API_KEY", "openssl rand -hex 24");
  if (pluginApiKey.length < PLUGIN_API_KEY_MIN_LENGTH) {
    throw new ConfigError(`PLUGIN_API_KEY must be at least ${PLUGIN_API_KEY_MIN_LENGTH} characters.`);
  }

  const adminIds = trimString(env.ADMIN_DISCORD_IDS)
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id !== "");

  const serverAddressRaw = trimString(env.MC_SERVER_ADDRESS);
  const mcServerAddress = serverAddressRaw === "" ? null : serverAddressRaw;

  const parsedPort = parseServerPort(env.MC_SERVER_PORT);
  if (parsedPort === INVALID_PORT) {
    throw new ConfigError("MC_SERVER_PORT must be a number from 1 to 65535.");
  }

  const ipv4LookupUrl = trimString(env.IPV4_LOOKUP_URL) || DEFAULT_IPV4_LOOKUP_URL;

  return {
    publicUrl,
    discordClientId,
    discordClientSecret,
    sessionSecret,
    pluginApiKey,
    adminIds,
    mcServerAddress,
    mcServerPort: parsedPort,
    ipv4LookupUrl,
  };
}

export function publicConfig(cfg: AppConfig): PublicConfig {
  return {
    serverAddress: cfg.mcServerAddress,
    serverPort: cfg.mcServerPort,
    ipv4LookupUrl: cfg.ipv4LookupUrl,
  };
}

export function publicConfigFromEnv(env: Env): PublicConfig {
  const serverAddressRaw = trimString(env?.MC_SERVER_ADDRESS);
  const parsedPort = parseServerPort(env?.MC_SERVER_PORT);
  return {
    serverAddress: serverAddressRaw === "" ? null : serverAddressRaw,
    serverPort: parsedPort === INVALID_PORT ? null : parsedPort,
    ipv4LookupUrl: trimString(env?.IPV4_LOOKUP_URL) || DEFAULT_IPV4_LOOKUP_URL,
  };
}
