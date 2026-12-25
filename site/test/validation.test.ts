import { describe, expect, it } from "vitest";
import { normalizeDiscordId, normalizeMcName } from "../src/validation";

describe("normalizeMcName", () => {
  it("accepts trimmed 3-16 character Java nicknames", () => {
    expect(normalizeMcName("Samo_Nozky")).toBe("Samo_Nozky");
    expect(normalizeMcName("  Kubo  ")).toBe("Kubo");
    expect(normalizeMcName("abc")).toBe("abc");
    expect(normalizeMcName("abcdefghijklmnop")).toBe("abcdefghijklmnop");
  });

  it("rejects invalid nicknames and non-string input", () => {
    expect(normalizeMcName("ab")).toBeNull();
    expect(normalizeMcName("bad-name")).toBeNull();
    expect(normalizeMcName("abcdefghijklmnopq")).toBeNull();
    expect(normalizeMcName("")).toBeNull();
    expect(normalizeMcName(42)).toBeNull();
  });
});

describe("normalizeDiscordId", () => {
  it("accepts 17-20 digit Discord snowflakes", () => {
    expect(normalizeDiscordId("284917305612345678")).toBe("284917305612345678");
    expect(normalizeDiscordId("12345678901234567")).toBe("12345678901234567");
    expect(normalizeDiscordId("12345678901234567890")).toBe("12345678901234567890");
  });

  it("rejects wrong lengths and non-numeric input", () => {
    expect(normalizeDiscordId("1234567890123456")).toBeNull();
    expect(normalizeDiscordId("123456789012345678901")).toBeNull();
    expect(normalizeDiscordId("@samo")).toBeNull();
    expect(normalizeDiscordId("123 abc")).toBeNull();
    expect(normalizeDiscordId(284917305612345678)).toBeNull();
  });
});
