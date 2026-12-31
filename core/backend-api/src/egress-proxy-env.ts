/**
 * Detect whether the process-wide egress proxy environment
 * (`HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY`, either case) applies to a URL.
 *
 * Bun's global `fetch` honors these variables; `node:http(s)` does not. The
 * guarded fetch's pinned transport is built on `node:http(s)`, so when an
 * operator has configured an egress proxy for a target, the guarded fetch
 * falls back to `fetch` for that request: the proxy is then the egress policy
 * boundary (it resolves the hostname itself), and routing around it would
 * break deployments that can only reach the internet through it.
 *
 * Deliberately GENEROUS: an `https:` target counts as proxied when either
 * `HTTPS_PROXY` or `HTTP_PROXY` is set. A false positive only means the
 * request keeps the previous (pre-flight-validated) `fetch` behavior; a false
 * negative would bypass a required proxy.
 *
 * @module
 */

/** The env shape read (injectable for tests). */
export type ProxyEnv = Readonly<Record<string, string | undefined>>;

function envValue({ env, name }: { env: ProxyEnv; name: string }): string {
  return (env[name] ?? env[name.toLowerCase()] ?? "").trim();
}

/**
 * True when `NO_PROXY` (or an explicit `noProxy` list) exempts
 * `hostname[:port]` from the proxy. Entries match a host exactly or as a
 * parent domain (`.internal` matches `x.internal` and `internal`).
 */
function noProxyMatches({
  noProxy,
  hostname,
  port,
}: {
  noProxy: string;
  hostname: string;
  port: string;
}): boolean {
  const host = hostname.toLowerCase().replaceAll(/^\[|\]$/g, "");
  for (const rawEntry of noProxy.split(/[\s,]+/)) {
    const entry = rawEntry.trim().toLowerCase();
    if (entry === "") continue;
    if (entry === "*") return true;
    let entryHost = entry;
    let entryPort: string | undefined;
    const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(entry);
    if (bracketed) {
      entryHost = bracketed[1] ?? "";
      entryPort = bracketed[2];
    } else {
      const portMatch = /^([^:]+):(\d+)$/.exec(entry);
      if (portMatch) {
        entryHost = portMatch[1] ?? "";
        entryPort = portMatch[2];
      }
    }
    if (entryPort !== undefined && entryPort !== port) continue;
    const bare = entryHost.replace(/^\*?\./, "");
    if (host === bare || host.endsWith(`.${bare}`)) return true;
  }
  return false;
}

/** The port a URL implies when it has none. */
function defaultPort(url: URL): string {
  if (url.port !== "") return url.port;
  return url.protocol === "https:" ? "443" : "80";
}

/**
 * True when an explicit no-proxy list exempts `url` from the proxy. The same
 * matching as `NO_PROXY`: entries match a host exactly or as a parent domain
 * (`.internal` matches `x.internal`).
 */
export function noProxyExempts({
  noProxy,
  url,
}: {
  noProxy: string;
  url: URL;
}): boolean {
  return noProxyMatches({
    noProxy,
    hostname: url.hostname,
    port: defaultPort(url),
  });
}

/**
 * True when the environment routes `url` through an egress proxy (and
 * `NO_PROXY` does not exempt it).
 */
export function proxyEnvAppliesTo({
  url,
  env = process.env,
}: {
  url: URL;
  env?: ProxyEnv;
}): boolean {
  const httpProxy = envValue({ env, name: "HTTP_PROXY" });
  const httpsProxy = envValue({ env, name: "HTTPS_PROXY" });
  const proxied =
    url.protocol === "https:"
      ? httpsProxy !== "" || httpProxy !== ""
      : httpProxy !== "";
  if (!proxied) return false;
  return !noProxyExempts({ noProxy: envValue({ env, name: "NO_PROXY" }), url });
}
