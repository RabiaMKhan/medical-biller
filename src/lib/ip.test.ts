import { anonymizeIp } from "./ip";

describe("anonymizeIp", () => {
  it("keeps the /24 network of an IPv4 address", () => {
    expect(anonymizeIp("203.0.113.57")).toBe("203.0.113.0");
    expect(anonymizeIp("::ffff:198.51.100.9")).toBe("198.51.100.0");
  });

  it("keeps the /48 prefix of an IPv6 address", () => {
    expect(anonymizeIp("2001:db8:85a3:8d3:1319:8a2e:370:7348")).toBe("2001:db8:85a3::");
    expect(anonymizeIp("2001:db8::1")).toBe("2001:db8::");
    expect(anonymizeIp("::1")).toBe("::");
  });

  it("never returns something it can't parse", () => {
    expect(anonymizeIp("not-an-ip")).toBe("unknown");
  });
});
