/**
 * Keep only the network part of an IP address: IPv4 /24 (203.0.113.57 → 203.0.113.0),
 * IPv6 /48 (2001:db8:85a3:8d3:… → 2001:db8:85a3::). Enough to spot a burst from one network,
 * not enough to identify a person.
 */
export function anonymizeIp(ip: string): string {
  const value = ip.trim().replace(/^::ffff:/i, ""); // IPv4 written as IPv6
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/.exec(value);
  if (v4) return `${v4[1]}.${v4[2]}.${v4[3]}.0`;
  if (value.includes(":")) {
    const [head] = value.split("::");
    const groups = head.split(":").filter(Boolean).slice(0, 3);
    return `${groups.join(":")}::`;
  }
  return "unknown";
}
