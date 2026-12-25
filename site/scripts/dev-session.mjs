#!/usr/bin/env node
// Local development helper: prints a signed `medovnik_session` cookie for `curl`/browser tests.
// Not a production route. Reads SESSION_SECRET from the environment first, then from site/.dev.vars.

import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DEFAULT_DAYS = 7;
const SECRET_MIN_LENGTH = 32;
const DISCORD_ID_RE = /^\d{17,20}$/;
const DEV_VARS_PATH = fileURLToPath(new URL("../.dev.vars", import.meta.url));

const USAGE =
  "Usage: node scripts/dev-session.mjs --uid <discord-id> [--username <name>] [--name <display>] [--avatar <hash>] [--days 7]";

function fail(message) {
  process.stderr.write(`dev-session: ${message}\n${USAGE}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  const options = {
    uid: undefined,
    username: "dev",
    name: "Dev",
    avatar: null,
    days: DEFAULT_DAYS,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      process.stdout.write(`${USAGE}\n`);
      process.exit(0);
    }
    if (!arg.startsWith("--")) fail(`unknown argument: ${arg}`);

    let flag = arg;
    let value;
    const eq = arg.indexOf("=");
    if (eq !== -1) {
      flag = arg.slice(0, eq);
      value = arg.slice(eq + 1);
    } else {
      if (i + 1 >= argv.length) fail(`missing value for ${flag}`);
      value = argv[++i];
      if (value.startsWith("--")) fail(`missing value for ${flag}`);
    }

    switch (flag) {
      case "--uid":
        options.uid = value;
        break;
      case "--username":
        if (value.trim() === "") fail("--username must not be empty");
        options.username = value;
        break;
      case "--name":
        if (value.trim() === "") fail("--name must not be empty");
        options.name = value;
        break;
      case "--avatar":
        options.avatar = value === "" ? null : value;
        break;
      case "--days": {
        const days = Number(value);
        if (!Number.isFinite(days) || days <= 0) {
          fail(`--days must be a positive number, got: ${value}`);
        }
        options.days = days;
        break;
      }
      default:
        fail(`unknown option: ${flag}`);
    }
  }

  if (options.uid === undefined) fail("--uid is required");
  if (!DISCORD_ID_RE.test(options.uid)) {
    fail("--uid must be a Discord ID (17-20 digits)");
  }
  return options;
}

function unquote(value) {
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return value.slice(1, -1);
    }
  }
  return value;
}

function readDevVars(path) {
  if (!existsSync(path)) return {};
  const vars = {};
  for (const rawLine of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;
    const withoutExport = line.startsWith("export ") ? line.slice("export ".length).trimStart() : line;
    const eq = withoutExport.indexOf("=");
    if (eq === -1) continue;
    const key = withoutExport.slice(0, eq).trim();
    const value = unquote(withoutExport.slice(eq + 1).trim());
    if (key !== "") vars[key] = value;
  }
  return vars;
}

function base64Url(value) {
  return Buffer.from(value, "utf8").toString("base64url");
}

const options = parseArgs(process.argv.slice(2));
const envSecret = process.env.SESSION_SECRET;
const secret = (envSecret !== undefined && envSecret !== "" ? envSecret : readDevVars(DEV_VARS_PATH).SESSION_SECRET ?? "").trim();

if (secret === "") {
  fail(`SESSION_SECRET is not set (environment or ${DEV_VARS_PATH})`);
}
if (secret.length < SECRET_MIN_LENGTH) {
  fail(`SESSION_SECRET must be at least ${SECRET_MIN_LENGTH} characters long`);
}

const iat = Math.floor(Date.now() / 1000);
const ttlSeconds = Math.round(options.days * 86400);
const payload = {
  uid: options.uid,
  uname: options.username,
  name: options.name,
  avatar: options.avatar,
  iat,
  exp: iat + ttlSeconds,
};

const signingInput = `v1.${base64Url(JSON.stringify(payload))}`;
const signature = createHmac("sha256", secret).update(signingInput).digest("base64url");
process.stdout.write(`medovnik_session=${signingInput}.${signature}\n`);
