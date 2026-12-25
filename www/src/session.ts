export const SESSION_COOKIE = "medovnik_session";
export const SESSION_TTL_SECONDS = 2592000;

const TOKEN_VERSION = "v1";

export interface SessionUser {
  uid: string;
  uname: string;
  name: string;
  avatar: string | null;
  iat: number;
  exp: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value: string): Uint8Array | null {
  if (value === "" || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function encodePayload(payload: unknown): string {
  return bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
}

function decodePayload(value: string): unknown {
  const bytes = base64UrlToBytes(value);
  if (bytes === null) return null;
  try {
    return JSON.parse(decoder.decode(bytes));
  } catch {
    return null;
  }
}

async function hmacSha256Base64Url(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(data));
  return bytesToBase64Url(new Uint8Array(signature));
}

export async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

export async function signSession(
  user: Omit<SessionUser, "iat" | "exp">,
  secret: string,
  nowSeconds: number,
  ttlSeconds: number = SESSION_TTL_SECONDS,
): Promise<string> {
  const payload: SessionUser = {
    uid: user.uid,
    uname: user.uname,
    name: user.name,
    avatar: user.avatar,
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };
  const signingInput = `${TOKEN_VERSION}.${encodePayload(payload)}`;
  const signature = await hmacSha256Base64Url(signingInput, secret);
  return `${signingInput}.${signature}`;
}

export async function verifySession(
  token: string | undefined,
  secret: string,
  nowSeconds: number,
): Promise<SessionUser | null> {
  try {
    if (typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 3 || parts[0] !== TOKEN_VERSION) return null;
    const [, encodedPayload, signature] = parts;
    if (encodedPayload === "" || signature === "") return null;

    const expected = await hmacSha256Base64Url(`${TOKEN_VERSION}.${encodedPayload}`, secret);
    if (!(await constantTimeEqual(signature, expected))) return null;

    const decoded = decodePayload(encodedPayload);
    if (typeof decoded !== "object" || decoded === null || Array.isArray(decoded)) return null;
    const record = decoded as Record<string, unknown>;

    const { uid, uname, name, avatar, iat, exp } = record;
    if (typeof uid !== "string" || typeof uname !== "string" || typeof name !== "string") {
      return null;
    }
    if (avatar !== null && typeof avatar !== "string") return null;
    if (typeof iat !== "number" || !Number.isFinite(iat)) return null;
    if (typeof exp !== "number" || !Number.isFinite(exp)) return null;
    if (!(exp > nowSeconds)) return null;

    return { uid, uname, name, avatar, iat, exp };
  } catch {
    return null;
  }
}
