import { describe, expect, it } from "vitest";
import { ipMatches, ipv6Prefix64, normalizeIp, normalizeIpv4, normalizeIpv6 } from "../src/ip";

describe("normalizeIpv4", () => {
  it("accepts strict dotted-quad addresses", () => {
    expect(normalizeIpv4("85.248.12.34")).toBe("85.248.12.34");
    expect(normalizeIpv4(" 85.248.12.34 ")).toBe("85.248.12.34");
    expect(normalizeIpv4("0.0.0.0")).toBe("0.0.0.0");
    expect(normalizeIpv4("255.255.255.255")).toBe("255.255.255.255");
  });

  it("rejects leading zeros, out-of-range octets and non-string input", () => {
    expect(normalizeIpv4("085.248.12.34")).toBeNull();
    expect(normalizeIpv4("256.1.1.1")).toBeNull();
    expect(normalizeIpv4("1.2.3")).toBeNull();
    expect(normalizeIpv4("1.2.3.4.5")).toBeNull();
    expect(normalizeIpv4("1.2.3.4:80")).toBeNull();
    expect(normalizeIpv4("")).toBeNull();
    expect(normalizeIpv4(42)).toBeNull();
    expect(normalizeIpv4(null)).toBeNull();
  });
});

describe("normalizeIpv6", () => {
  it("canonicalizes case, leading zeros and zero runs", () => {
    expect(normalizeIpv6("2A02:0DB8:0000:0000:0000:0000:0000:0001")).toBe("2a02:db8::1");
    expect(normalizeIpv6("2001:db8:0:0:1:0:0:1")).toBe("2001:db8::1:0:0:1");
    expect(normalizeIpv6("::")).toBe("::");
    expect(normalizeIpv6("::1")).toBe("::1");
  });

  it("strips zone ids and enclosing brackets", () => {
    expect(normalizeIpv6("fe80::1%eth0")).toBe("fe80::1");
    expect(normalizeIpv6("[2001:db8::1]")).toBe("2001:db8::1");
  });

  it("supports embedded IPv4 and rejects malformed input", () => {
    expect(normalizeIpv6("::ffff:85.248.12.34")).toBe("::ffff:55f8:c22");
    expect(normalizeIpv6("1::2::3")).toBeNull();
    expect(normalizeIpv6("1:2:3:4:5:6:7")).toBeNull();
    expect(normalizeIpv6("1:2:3:4:5:6:7:8:9")).toBeNull();
    expect(normalizeIpv6("gggg::1")).toBeNull();
    expect(normalizeIpv6("12345::1")).toBeNull();
    expect(normalizeIpv6("85.248.12.34")).toBeNull();
    expect(normalizeIpv6(42)).toBeNull();
  });
});

describe("normalizeIp", () => {
  it("detects IPv4, IPv6 and IPv4-mapped IPv6", () => {
    expect(normalizeIp("::ffff:85.248.12.34")).toEqual({ kind: "ipv4", value: "85.248.12.34" });
    expect(normalizeIp("0:0:0:0:0:ffff:85.248.12.34")).toEqual({
      kind: "ipv4",
      value: "85.248.12.34",
    });
    expect(normalizeIp("85.248.12.34")).toEqual({ kind: "ipv4", value: "85.248.12.34" });
    expect(normalizeIp("2A02:0DB8::1")).toEqual({ kind: "ipv6", value: "2a02:db8::1" });
    expect(normalizeIp("not-an-ip")).toBeNull();
    expect(normalizeIp(undefined)).toBeNull();
  });
});

describe("ipv6Prefix64", () => {
  it("returns the first four hextets", () => {
    expect(ipv6Prefix64("2001:db8:1:2:aaaa::1")).toBe("2001:db8:1:2::");
  });
});

describe("ipMatches", () => {
  it("matches IPv4 exactly, including mapped IPv6 connecting addresses", () => {
    expect(ipMatches({ ipv4: "85.248.12.34", ipv6: null }, "::ffff:85.248.12.34")).toBe(true);
    expect(ipMatches({ ipv4: "85.248.12.34", ipv6: null }, "85.248.12.35")).toBe(false);
    expect(ipMatches({ ipv4: null, ipv6: null }, "85.248.12.34")).toBe(false);
  });

  it("matches IPv6 within the same /64 prefix", () => {
    expect(ipMatches({ ipv4: null, ipv6: "2001:db8:1:2::10" }, "2001:db8:1:2:ffff::99")).toBe(
      true,
    );
    expect(ipMatches({ ipv4: null, ipv6: "2001:db8:1:2::10" }, "2001:db8:1:3::10")).toBe(false);
    expect(ipMatches({ ipv4: null, ipv6: null }, "2001:db8:1:2::10")).toBe(false);
  });

  it("returns false for invalid connecting addresses", () => {
    expect(ipMatches({ ipv4: "85.248.12.34", ipv6: "2001:db8::1" }, "nonsense")).toBe(false);
  });
});
