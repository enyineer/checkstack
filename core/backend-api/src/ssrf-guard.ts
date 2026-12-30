/**
 * SSRF guard for in-process HTTP egress (e.g. the HTTP healthcheck collector
 * running on the trusted core, not in the kernel-isolated script sandbox).
 *
 * Monitoring is legitimately allowed to probe internal/RFC1918 hosts, so this
 * is NOT a blanket internal-network block. It is a SECURE DEFAULT that denies
 * the high-value cloud-metadata + link-local ranges (the same
 * `ALWAYS_BLOCKED_CIDRS` the sandbox enforces) and is operator-extensible.
 *
 * Two properties matter:
 *
 *  1. We resolve the target host to IP(s) and check the CONNECTED IP, not just
 *     the hostname, so a name that resolves to a blocked range is rejected.
 *  2. IPv6 spellings of an IPv4 address (IPv4-mapped `::ffff:a9fe:a9fe`,
 *     IPv4-compatible, NAT64 `64:ff9b::/96`, 6to4, Teredo) are canonicalized:
 *     the embedded IPv4 is ALSO checked against the v4 ranges, so a denied v4
 *     target cannot be smuggled through its IPv6 form.
 *
 * `createGuardedFetch` pins every direct connection to the validated address
 * set (`resolveAndValidateAddresses` + a custom socket `lookup`), closing the
 * DNS-rebind window. The HTTP health check deliberately stays on native
 * `fetch` (HTTP/2 + timing) and keeps a narrow rebind window - see the design
 * note in `guarded-fetch.ts`. `pinUrlToIp` remains for callers that pin by URL.
 *
 * IP/CIDR matching only (no DNS-name allowlisting) - the same scope as the
 * sandbox's v1 egress filter.
 *
 * @module
 */

import { isBrandedInstance } from "@checkstack/common";
import { isIP } from "node:net";
import { lookup } from "node:dns/promises";
import { ALWAYS_BLOCKED_CIDRS } from "./script-sandbox/network";

/**
 * The default egress denylist for the in-process HTTP collector: exactly the
 * cloud-metadata + link-local ranges. RFC1918 / internal probing stays ALLOWED
 * by default (a monitoring tool's job). Operators extend this via config.
 */
export const DEFAULT_EGRESS_DENY_CIDRS: readonly string[] = ALWAYS_BLOCKED_CIDRS;

/**
 * Link-local and cloud metadata addresses only. For checks that monitor private
 * networks: IPv6 unique-local addresses are private hosts, like RFC1918, so
 * only the metadata addresses among them are refused.
 */
export const LINK_LOCAL_AND_METADATA_CIDRS: readonly string[] = [
  "169.254.0.0/16",
  "fe80::/10",
  // AWS and GCP instance metadata over IPv6.
  "fd00:ec2::254/128",
  "fd20:ce::254/128",
];

const SSRF_BLOCKED_ERROR_BRAND = Symbol.for("checkstack.backend-api.SsrfBlockedError");

/** Error thrown when a target resolves to a denied egress destination. */
export class SsrfBlockedError extends Error {
  /** Recognized by `instanceof` across copies of this package. */
  readonly [SSRF_BLOCKED_ERROR_BRAND] = true as const;

  static [Symbol.hasInstance](value: unknown): boolean {
    return isBrandedInstance({
      self: this,
      base: SsrfBlockedError,
      brand: SSRF_BLOCKED_ERROR_BRAND,
      value,
    });
  }

  readonly host: string;
  readonly blockedIp: string;
  readonly cidr: string;

  constructor({
    host,
    blockedIp,
    cidr,
  }: {
    host: string;
    blockedIp: string;
    cidr: string;
  }) {
    super(
      `Refusing to connect to ${host}: resolved IP ${blockedIp} is in the ` +
        `denied egress range ${cidr} (cloud-metadata/link-local by default).`,
    );
    this.host = host;
    this.blockedIp = blockedIp;
    this.cidr = cidr;
    this.name = "SsrfBlockedError";
  }
}

// ---------------------------------------------------------------------------
// CIDR matching (pure, dependency-free, IPv4 + IPv6)
// ---------------------------------------------------------------------------

interface ParsedCidr {
  /** Big-integer form of the network address. */
  network: bigint;
  /** Prefix length in bits. */
  prefix: number;
  /** 4 (IPv4) or 6 (IPv6). */
  version: 4 | 6;
}

/** Expand an IPv4 dotted-quad into a 32-bit bigint, or null if malformed. */
function ipv4ToBigInt(ip: string): bigint | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0n;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = (value << 8n) | BigInt(octet);
  }
  return value;
}

/** Split one side of a `::`-compressed IPv6 string into hextet groups. */
function expandIpv6Side(side: string): string[] {
  if (side === "") return [];
  return side.split(":");
}

const IPV6_GROUP_MASK = 0xFF_FFn;

/**
 * Expand an IPv6 address (including `::` compression and embedded IPv4) into a
 * 128-bit bigint, or null if malformed.
 */
function ipv6ToBigInt(ip: string): bigint | null {
  // Split off a zone id (`fe80::1%eth0`) if present.
  const zoneless = ip.split("%")[0];
  const halves = zoneless.split("::");
  if (halves.length > 2) return null;

  let head = expandIpv6Side(halves[0] ?? "");
  let tail = halves.length === 2 ? expandIpv6Side(halves[1] ?? "") : [];

  // Handle an embedded IPv4 tail (e.g. ::ffff:1.2.3.4).
  const embedded = (tail.length > 0 ? tail : head).at(-1);
  if (embedded !== undefined && embedded.includes(".")) {
    const v4 = ipv4ToBigInt(embedded);
    if (v4 === null) return null;
    const hi = (v4 >> 16n) & IPV6_GROUP_MASK;
    const lo = v4 & IPV6_GROUP_MASK;
    const replacement = [hi.toString(16), lo.toString(16)];
    if (tail.length > 0) tail = [...tail.slice(0, -1), ...replacement];
    else head = [...head.slice(0, -1), ...replacement];
  }

  const totalGroups = head.length + tail.length;
  if (halves.length === 1) {
    if (totalGroups !== 8) return null;
  } else {
    if (totalGroups > 7) return null; // `::` must elide at least one group
  }

  const fill = Array.from({ length: 8 - totalGroups }, () => "0");
  const groups = [...head, ...fill, ...tail];
  if (groups.length !== 8) return null;

  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
    value = (value << 16n) | BigInt(Number.parseInt(group, 16));
  }
  return value;
}

/** Parse an IP literal into a bigint + version, or null if invalid. */
function parseIp(ip: string): { value: bigint; version: 4 | 6 } | null {
  const family = isIP(ip);
  if (family === 4) {
    const value = ipv4ToBigInt(ip);
    return value === null ? null : { value, version: 4 };
  }
  if (family === 6) {
    const value = ipv6ToBigInt(ip);
    return value === null ? null : { value, version: 6 };
  }
  return null;
}

/** Parse a CIDR string (`10.0.0.0/8`, `fc00::/7`) into a `ParsedCidr`. */
export function parseCidr(cidr: string): ParsedCidr | null {
  const [addr, prefixStr] = cidr.split("/");
  if (addr === undefined || prefixStr === undefined) return null;
  const prefix = Number(prefixStr);
  if (!Number.isInteger(prefix) || prefix < 0) return null;
  const parsed = parseIp(addr);
  if (parsed === null) return null;
  const maxPrefix = parsed.version === 4 ? 32 : 128;
  if (prefix > maxPrefix) return null;
  return { network: parsed.value, prefix, version: parsed.version };
}

const U32_MASK = 0xFF_FF_FF_FFn;

/** Extract `width` bits of `value` starting `shift` bits from the right. */
function bitsAt({
  value,
  shift,
  width,
}: {
  value: bigint;
  shift: number;
  width: number;
}): bigint {
  return (value >> BigInt(shift)) & ((1n << BigInt(width)) - 1n);
}

/**
 * The IPv4 addresses an IPv6 address EMBEDS (and that the kernel / a
 * translator may actually deliver traffic to). Without this, an attacker can
 * spell a denied IPv4 target as IPv6 (`::ffff:a9fe:a9fe` is 169.254.169.254)
 * and slip past every v4 deny range, because the v6 form never matches a v4
 * CIDR. Covered forms:
 *
 * - IPv4-mapped           `::ffff:0:0/96`        (low 32 bits)
 * - IPv4-translated SIIT  `::ffff:0:0:0/96`      (low 32 bits)
 * - IPv4-compatible       `::/96` (deprecated)   (low 32 bits; `::` / `::1`
 *   and other tiny values are the v6 unspecified/loopback addresses, not v4)
 * - NAT64 well-known      `64:ff9b::/96`         (low 32 bits)
 * - NAT64 local-use       `64:ff9b:1::/48`       (low 32 bits, RFC 6052 /96)
 * - 6to4                  `2002::/16`            (bits 80..111)
 * - Teredo                `2001::/32`            (server v4 + obfuscated client)
 */
export function embeddedIpv4Values(value: bigint): bigint[] {
  const low32 = value & U32_MASK;
  const top96 = value >> 32n;
  const top16 = bitsAt({ value, shift: 112, width: 16 });
  const top32 = bitsAt({ value, shift: 96, width: 32 });
  const top48 = bitsAt({ value, shift: 80, width: 48 });

  // ::ffff:a.b.c.d (mapped)
  if (top96 === 0xFF_FFn) return [low32];
  // ::ffff:0:a.b.c.d (SIIT translated)
  if (top96 === 0xFF_FF_00_00n) return [low32];
  // ::a.b.c.d (compatible). Values <= 0xffff are `::`, `::1`, ... - genuine
  // IPv6 special addresses, not an embedded IPv4.
  if (top96 === 0n) return low32 > 0xFF_FFn ? [low32] : [];
  // 64:ff9b::a.b.c.d (NAT64 well-known prefix)
  if (top96 === 0x64_FF_9B_00_00_00_00_00_00_00_00n) return [low32];
  // 64:ff9b:1::/48 (NAT64 local-use prefix, /96 embedding)
  if (top48 === 0x64_FF_9B_00_01n) return [low32];
  // 2002:AABB:CCDD::/48 (6to4)
  if (top16 === 0x20_02n) return [bitsAt({ value, shift: 80, width: 32 })];
  // 2001:0000:SSSS:SSSS:flags:port:~CCCC:~CCCC (Teredo)
  if (top32 === 0x20_01_00_00n) {
    return [bitsAt({ value, shift: 64, width: 32 }), low32 ^ U32_MASK];
  }
  return [];
}

/** True when a parsed value falls inside `cidr` (same-version masked match). */
function valueInCidr(value: bigint, cidr: ParsedCidr): boolean {
  // A /0 means "everything"; avoid shifting by the full width.
  if (cidr.prefix === 0) return true;
  const totalBits = cidr.version === 4 ? 32 : 128;
  const hostBits = BigInt(totalBits - cidr.prefix);
  const mask = ((1n << BigInt(cidr.prefix)) - 1n) << hostBits;
  return (value & mask) === (cidr.network & mask);
}

/**
 * True when `ip` falls inside `cidr`. An IPv6 address that EMBEDS an IPv4
 * address (mapped, compatible, NAT64, 6to4, Teredo - see
 * {@link embeddedIpv4Values}) matches when EITHER the IPv6 form matches a v6
 * range OR the embedded IPv4 matches a v4 range, so a denied v4 target cannot
 * be smuggled through its IPv6 spelling.
 */
export function ipInCidr(ip: string, cidr: ParsedCidr): boolean {
  const parsed = parseIp(ip);
  if (parsed === null) return false;
  if (parsed.version === cidr.version) {
    return valueInCidr(parsed.value, cidr);
  }
  if (parsed.version === 6 && cidr.version === 4) {
    return embeddedIpv4Values(parsed.value).some((v4) =>
      valueInCidr(v4, cidr),
    );
  }
  return false;
}

/**
 * Find the first denied CIDR that contains `ip`, or null if none match.
 * Invalid CIDR strings in the denylist are skipped (fail-open per-entry, but
 * the default list is well-formed and operator-supplied entries that don't
 * parse simply do not block - they never accidentally allow something).
 */
export function findBlockingCidr({
  ip,
  denyCidrs,
}: {
  ip: string;
  denyCidrs: readonly string[];
}): string | null {
  for (const raw of denyCidrs) {
    const parsed = parseCidr(raw);
    if (parsed === null) continue;
    if (ipInCidr(ip, parsed)) return raw;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Host resolution + validation
// ---------------------------------------------------------------------------

/** A resolved + validated target: the IP to actually connect to. */
export interface ResolvedTarget {
  /** The original hostname from the URL (for the Host header / SNI). */
  host: string;
  /** The validated IP literal to pin the connection to. */
  ip: string;
  /** 4 or 6. */
  family: 4 | 6;
}

type LookupFn = (
  hostname: string,
) => Promise<Array<{ address: string; family: number }>>;

const systemLookup: LookupFn = (hostname) => lookup(hostname, { all: true });

/** Every address a host resolved to, ALL of them validated against the denylist. */
export interface ResolvedAddresses {
  /** The original hostname from the URL (for the Host header / SNI). */
  host: string;
  /** Every validated address, in resolver order (never empty). */
  addresses: Array<{ address: string; family: 4 | 6 }>;
}

/**
 * Resolve `host` to ALL its IP(s) and reject if ANY resolved IP is in
 * `denyCidrs`. Returns every validated address so a caller can pin the
 * connection to exactly this set (see the pinned transport behind
 * `createGuardedFetch`) instead of letting the HTTP client re-resolve.
 *
 * Rejecting when ANY resolved address is blocked (rather than picking an
 * allowed one) is deliberate: a name that resolves to BOTH a public IP and the
 * metadata IP is a classic rebind/confusion vector, so we refuse it outright.
 *
 * A bare IP literal in the URL is validated directly (no DNS).
 */
export async function resolveAndValidateAddresses({
  host,
  denyCidrs = DEFAULT_EGRESS_DENY_CIDRS,
  lookupFn = systemLookup,
  skipDenied = false,
}: {
  host: string;
  denyCidrs?: readonly string[];
  lookupFn?: LookupFn;
  /**
   * Leave denied addresses of a name out instead of refusing the name, when it
   * has others. Only for a caller that connects to the returned addresses.
   */
  skipDenied?: boolean;
}): Promise<ResolvedAddresses> {
  // Strip IPv6 brackets if the URL carried them (`[::1]`).
  const bareHost = host.startsWith("[") && host.endsWith("]")
    ? host.slice(1, -1)
    : host;

  const literalFamily = isIP(bareHost);
  if (literalFamily !== 0) {
    const blocking = findBlockingCidr({ ip: bareHost, denyCidrs });
    if (blocking !== null) {
      throw new SsrfBlockedError({ host, blockedIp: bareHost, cidr: blocking });
    }
    return {
      host,
      addresses: [{ address: bareHost, family: literalFamily === 4 ? 4 : 6 }],
    };
  }

  const records = await lookupFn(bareHost);
  if (records.length === 0) {
    throw new Error(`DNS lookup for ${host} returned no addresses.`);
  }

  // Reject if ANY resolved address is denied (rebind/confusion guard).
  const allowed: typeof records = [];
  let denied: SsrfBlockedError | undefined;
  for (const record of records) {
    const blocking = findBlockingCidr({ ip: record.address, denyCidrs });
    if (blocking === null) {
      allowed.push(record);
      continue;
    }
    denied = new SsrfBlockedError({
      host,
      blockedIp: record.address,
      cidr: blocking,
    });
    if (!skipDenied) throw denied;
  }
  if (denied && allowed.length === 0) throw denied;

  return {
    host,
    addresses: allowed.map((record) => ({
      address: record.address,
      family: isIP(record.address) === 4 ? 4 : 6,
    })),
  };
}

/**
 * Resolve `host` to its IP(s), reject if ANY resolved IP is in `denyCidrs`,
 * and return the first allowed IP to pin the connection to. See
 * {@link resolveAndValidateAddresses} for the full validated set.
 */
export async function resolveAndValidateHost({
  host,
  denyCidrs = DEFAULT_EGRESS_DENY_CIDRS,
  lookupFn = systemLookup,
}: {
  host: string;
  denyCidrs?: readonly string[];
  lookupFn?: LookupFn;
}): Promise<ResolvedTarget> {
  const resolved = await resolveAndValidateAddresses({
    host,
    denyCidrs,
    lookupFn,
  });
  const chosen = resolved.addresses[0];
  return { host, ip: chosen.address, family: chosen.family };
}

/**
 * Rewrite a URL so its host component is the validated IP literal, preserving
 * scheme, port, path, query, and fragment. IPv6 literals are bracketed. The
 * caller restores the original `Host` header and (for https) TLS SNI so the
 * server still sees the intended virtual host.
 */
export function pinUrlToIp(originalUrl: string, ip: string): string {
  const parsed = new URL(originalUrl);
  parsed.hostname = isIP(ip) === 6 ? `[${ip}]` : ip;
  return parsed.toString();
}
