/**
 * SSRF guards for the `ai.probeUrl` tool. The probe issues an outbound HTTP
 * request FROM THE CORE BACKEND, so it must never be steerable at internal
 * services, the loopback interface, or the cloud metadata endpoint. These pure
 * helpers (URL shape + IP-range classification) are unit-tested; the network
 * call itself lives in `probe-url.ts` and uses them to validate the URL AND
 * every DNS-resolved IP before connecting.
 */

import { findBlockingCidr } from "@checkstack/backend-api";

/** Max response body we read from a probe (avoid memory blow-ups). */
export const PROBE_MAX_BODY_BYTES = 256 * 1024;
/** Probe request timeout. */
export const PROBE_TIMEOUT_MS = 5000;

/** Hostnames that must never be probed regardless of DNS. */
const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata.google.internal",
]);

/**
 * The probe's egress denylist. Stricter than the platform default
 * (`DEFAULT_EGRESS_DENY_CIDRS`, which keeps RFC1918 reachable for monitoring):
 * an AI-steered probe must never reach ANY internal address, so this covers
 * loopback, RFC1918, link-local (incl. the cloud metadata 169.254.169.254),
 * CGNAT, "this host", the 192.0.x special-purpose nets, multicast/reserved,
 * and the IPv6 loopback / unspecified / ULA / link-local / multicast ranges.
 *
 * Matching goes through the shared `findBlockingCidr`, which canonicalizes
 * IPv6 spellings of an IPv4 address (IPv4-mapped `::ffff:a9fe:a9fe` - the form
 * WHATWG `URL` normalizes `[::ffff:169.254.169.254]` to -, IPv4-compatible,
 * NAT64 `64:ff9b::/96`, 6to4, Teredo) and checks the embedded IPv4 too.
 */
export const PROBE_DENY_CIDRS: readonly string[] = [
  "0.0.0.0/8", // "this host"
  "10.0.0.0/8",
  "100.64.0.0/10", // CGNAT
  "127.0.0.0/8", // loopback
  "169.254.0.0/16", // link-local + cloud metadata
  "172.16.0.0/12",
  "192.0.0.0/16", // 192.0.0.0/24 IETF + 192.0.2.0/24 TEST-NET-1
  "192.168.0.0/16",
  "224.0.0.0/3", // multicast + reserved + broadcast
  "::/128", // unspecified
  "::1/128", // loopback
  "fc00::/7", // ULA
  "fe80::/10", // link-local
  "ff00::/8", // multicast
];

/** True when an IP literal is private/reserved and must NOT be probed. */
export function isPrivateIp(ip: string): boolean {
  const bare = ip.startsWith("[") && ip.endsWith("]") ? ip.slice(1, -1) : ip;
  return findBlockingCidr({ ip: bare, denyCidrs: PROBE_DENY_CIDRS }) !== null;
}

/** The validated, safe-to-fetch parse of a probe URL. */
export interface SafeProbeUrl {
  url: URL;
  hostname: string;
}

/**
 * Validate a probe URL's SHAPE (before DNS): it must be a well-formed http(s)
 * URL, not a blocked hostname, and not an IP literal in a private range. Throws
 * with a clear message on rejection. DNS-resolved IPs are checked separately at
 * fetch time against {@link PROBE_DENY_CIDRS} (this catches a hostname that
 * resolves to a private IP, which the shape check cannot see).
 */
export function parseSafeProbeUrl(raw: string): SafeProbeUrl {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Invalid URL: "${raw}".`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(
      `Only http and https URLs can be probed (got "${url.protocol}").`,
    );
  }
  const hostname = url.hostname.replaceAll(/^\[|\]$/g, "").toLowerCase(); // unwrap [::1]
  if (!hostname) {
    throw new Error("URL has no host.");
  }
  if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith(".localhost")) {
    throw new Error(`Refusing to probe a loopback/internal host: "${hostname}".`);
  }
  // If the host is an IP literal, reject private ranges up front.
  const looksLikeIp = /^[\d.]+$/.test(hostname) || hostname.includes(":");
  if (looksLikeIp && isPrivateIp(hostname)) {
    throw new Error(
      `Refusing to probe a private/reserved address: "${hostname}".`,
    );
  }
  return { url, hostname };
}
