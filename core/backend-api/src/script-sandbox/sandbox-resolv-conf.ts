import { readFileSync, realpathSync } from "node:fs";

/**
 * Name resolution inside the rootless egress namespace.
 *
 * The namespace has its own loopback, so a resolver the host reaches over
 * loopback (Docker's embedded resolver at 127.0.0.11 on every compose network, a
 * systemd stub at 127.0.0.53) does not exist in there, and link-local resolvers
 * (169.254.0.0/16) are always dropped by the egress filter. slirp4netns runs a
 * DNS forwarder for exactly this case: it runs outside the namespace and passes
 * queries on to the host's own resolver.
 */

/** Address of slirp4netns' built-in DNS forwarder, seen from the namespace. */
export const SLIRP4NETNS_DNS = "10.0.2.3";

const RESOLV_CONF_PATH = "/etc/resolv.conf";

export interface HostResolvConf {
  /** The file behind `/etc/resolv.conf` (it is often a symlink). */
  path: string;
  content: string;
}

export interface SandboxResolvConf {
  /** Where the replacement is bound inside the namespace. */
  destination: string;
  content: string;
}

/** The host's resolver configuration, or undefined when it has none. */
export function readHostResolvConf(): HostResolvConf | undefined {
  try {
    const path = realpathSync(RESOLV_CONF_PATH);
    return { path, content: readFileSync(path, "utf8") };
  } catch {
    // No resolver file: the namespace behaves like the host, nothing to replace.
    return undefined;
  }
}

function isNameserver(line: string): boolean {
  return /^\s*nameserver\s/.test(line);
}

function isUnreachableFromNamespace(address: string): boolean {
  return (
    address === "::1" ||
    address.startsWith("127.") ||
    address.startsWith("169.254.") ||
    address === "0.0.0.0"
  );
}

/**
 * The resolver file to bind into the namespace, or undefined when the host's
 * own file works there. The host's other lines (`search`, `options`) are kept.
 */
export function resolveSandboxResolvConf({
  host,
}: {
  host: HostResolvConf | undefined;
}): SandboxResolvConf | undefined {
  if (host === undefined) return undefined;
  const lines = host.content.split("\n");
  const nameservers = lines
    .filter((line) => isNameserver(line))
    .map((line) => line.trim().split(/\s+/)[1] ?? "");
  if (!nameservers.some((address) => isUnreachableFromNamespace(address))) {
    return undefined;
  }
  return {
    destination: host.path,
    content: [
      `nameserver ${SLIRP4NETNS_DNS}`,
      ...lines.filter((line) => !isNameserver(line) && line.trim() !== ""),
      "",
    ].join("\n"),
  };
}
