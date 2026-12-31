import { isIP } from "node:net";
import { PEER_IP_HEADER } from "@checkstack/backend-api";

/**
 * Client-IP resolution for rate limiting and session metadata.
 *
 * By default Checkstack keys IP-based limits on the FIRST `X-Forwarded-For`
 * entry (falling back to `X-Real-IP`). That entry is supplied by the client and
 * therefore spoofable, but changing the default would break every deployment
 * that sits behind a proxy chain whose shape we do not know. Operators can
 * therefore OPT IN to a strict mode by declaring how many reverse proxies they
 * run in front of Checkstack:
 *
 * ```env
 * CHECKSTACK_TRUSTED_PROXY_HOPS=1
 * ```
 *
 * With N trusted hops, every trusted proxy appends the address it received the
 * request from, so the real client address is the N-th entry counted from the
 * RIGHT of `X-Forwarded-For`. Entries further left were written by the client
 * and are ignored.
 */

/** Opt-in env var: number of trusted reverse proxies in front of Checkstack. */
export const TRUSTED_PROXY_HOPS_ENV = "CHECKSTACK_TRUSTED_PROXY_HOPS";

/**
 * Header Checkstack sets (and always overwrites) on requests it hands to
 * better-auth, carrying the client IP resolved by {@link clientIpForLimits}. It
 * is the only header better-auth reads the address from.
 */
export const CLIENT_IP_HEADER = "x-checkstack-client-ip";

/**
 * Parse the trusted-proxy hop count. Returns `undefined` (legacy behavior) for
 * an unset, empty, non-integer, or non-positive value.
 */
export function parseTrustedProxyHops({
  raw,
}: {
  raw: string | undefined;
}): number | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const hops = Number.parseInt(trimmed, 10);
  return hops >= 1 ? hops : undefined;
}

/** Read {@link TRUSTED_PROXY_HOPS_ENV} from the process environment. */
export function trustedProxyHopsFromEnv(): number | undefined {
  return parseTrustedProxyHops({ raw: process.env[TRUSTED_PROXY_HOPS_ENV] });
}

/**
 * Resolve the client IP of a request.
 *
 * - `trustedProxyHops` undefined (default): first `X-Forwarded-For` entry, then
 *   `X-Real-IP` - the historical behavior.
 * - `trustedProxyHops` = N: the N-th `X-Forwarded-For` entry from the right. If
 *   the chain is shorter than N, the leftmost entry is used. Without an
 *   `X-Forwarded-For` header the request did not pass the trusted proxies, so
 *   no (spoofable) header is trusted and `undefined` is returned.
 */
export function resolveClientIp({
  headers,
  trustedProxyHops,
}: {
  headers: Headers;
  trustedProxyHops: number | undefined;
}): string | undefined {
  const forwarded = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  if (trustedProxyHops === undefined) {
    return forwarded[0] || headers.get("x-real-ip") || undefined;
  }

  if (forwarded.length === 0) return undefined;
  const index = Math.max(0, forwarded.length - trustedProxyHops);
  return forwarded[index];
}

/** A plain address out of a header entry (`1.2.3.4:5678`, `[2001:db8::1]:443`). */
function plainIp(entry: string | undefined): string | undefined {
  if (!entry) return undefined;
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(entry)?.[1];
  const withPort = /^(\d+\.\d+\.\d+\.\d+):\d+$/.exec(entry)?.[1];
  const ip = bracketed ?? withPort ?? entry;
  return isIP(ip) === 0 ? undefined : ip;
}

/**
 * The address an IP-based limit counts a request against: the client IP of
 * {@link resolveClientIp}, else the address the connection came from. A request
 * without a usable header must not share one counter with everybody else, or a
 * few people signing in at once lock each other out.
 */
export function clientIpForLimits({
  headers,
  trustedProxyHops,
}: {
  headers: Headers;
  trustedProxyHops: number | undefined;
}): string | undefined {
  return (
    plainIp(resolveClientIp({ headers, trustedProxyHops })) ??
    plainIp(headers.get(PEER_IP_HEADER) ?? undefined)
  );
}
