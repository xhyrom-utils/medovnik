import { describe, expect, it } from "vitest";
import {
  SESSION_TTL_SECONDS,
  constantTimeEqual,
  signSession,
  verifySession,
} from "../src/session";

const SECRET = "test-session-secret-0123456789abcdef";
const USER = {
  uid: "100000000000000001",
  uname: "samo",
  name: "Samo",
  avatar: null,
};

describe("session tokens", () => {
  it("round-trips a signed session", async () => {
    const token = await signSession(USER, SECRET, 1_800_000_000);
    const verified = await verifySession(token, SECRET, 1_800_000_100);
    expect(verified).toEqual({
      ...USER,
      iat: 1_800_000_000,
      exp: 1_800_000_000 + SESSION_TTL_SECONDS,
    });
    expect(SESSION_TTL_SECONDS).toBe(2592000);
  });

  it("rejects tampered tokens", async () => {
    const token = await signSession(USER, SECRET, 1_800_000_000);
    const tampered = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
    expect(await verifySession(tampered, SECRET, 1_800_000_100)).toBeNull();
  });

  it("rejects expired tokens at the exact expiry time", async () => {
    const token = await signSession(USER, SECRET, 1_800_000_000);
    expect(await verifySession(token, SECRET, 1_800_000_000 + SESSION_TTL_SECONDS)).toBeNull();
  });

  it("rejects a different secret and malformed tokens", async () => {
    const token = await signSession(USER, SECRET, 1_800_000_000);
    expect(await verifySession(token, "another-secret-0123456789abcdefgh", 1_800_000_100)).toBeNull();
    expect(await verifySession("nonsense", SECRET, 1_800_000_100)).toBeNull();
    expect(await verifySession(undefined, SECRET, 1_800_000_100)).toBeNull();
    expect(await verifySession("v1.e30.AAAA", SECRET, 1_800_000_100)).toBeNull();
  });
});

describe("constantTimeEqual", () => {
  it("compares strings", async () => {
    expect(await constantTimeEqual("abc", "abc")).toBe(true);
    expect(await constantTimeEqual("abc", "abd")).toBe(false);
    expect(await constantTimeEqual("abc", "abcd")).toBe(false);
  });
});
