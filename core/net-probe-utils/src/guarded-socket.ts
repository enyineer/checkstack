import { extractErrorMessage } from "@checkstack/common";
import net, { isIP, type Socket } from "node:net";
import tls, { type TLSSocket } from "node:tls";
import {
  DEFAULT_EGRESS_DENY_CIDRS,
  LINK_LOCAL_AND_METADATA_CIDRS,
  resolveAndValidateAddresses,
  resolveAndValidateHost,
} from "@checkstack/backend-api";

type LookupFn = Parameters<typeof resolveAndValidateHost>[0]["lookupFn"];

/** Egress policy every guarded connect applies. */
export interface EgressPolicy {
  /** Replaces the denied ranges; a host with any denied address is refused. */
  denyCidrs?: readonly string[];
  /** Extra CIDRs to deny on top of the platform defaults (cloud metadata, link-local). */
  extraDenyCidrs?: readonly string[];
  /** DNS resolver override (tests). */
  lookupFn?: LookupFn;
}

export interface TlsTrust {
  /** Verify the server certificate chain and host name (default true). */
  rejectUnauthorized?: boolean;
  /** Trusted CA list (system roots plus the platform's trusted certificates). */
  ca?: string[];
  /** SNI / verification name. Defaults to `host` unless that is an IP literal. */
  servername?: string;
}

function sniFor({
  host,
  servername,
}: {
  host: string;
  servername: string | undefined;
}): string | undefined {
  if (servername !== undefined && servername !== "") return servername;
  return isIP(host) === 0 ? host : undefined;
}

/**
 * Resolve `host` and refuse a target in the egress denylist. Returns the
 * validated address the connection is PINNED to, so a second DNS answer
 * cannot redirect the connect (closes the DNS-rebind window for raw sockets).
 */
export async function resolveGuardedTarget({
  host,
  policy = {},
}: {
  host: string;
  policy?: EgressPolicy;
}): Promise<{ ip: string; family: 4 | 6; dnsMs: number }> {
  const started = performance.now();
  const target = await resolveAndValidateHost({
    host,
    denyCidrs: [
      ...(policy.denyCidrs ?? DEFAULT_EGRESS_DENY_CIDRS),
      ...(policy.extraDenyCidrs ?? []),
    ],
    ...(policy.lookupFn ? { lookupFn: policy.lookupFn } : {}),
  });
  return {
    ip: target.ip,
    family: target.family,
    dnsMs: Math.max(0, Math.round(performance.now() - started)),
  };
}

/** One address the guard checked; connect to `ip`, never to the name again. */
export interface GuardedAddress {
  ip: string;
  family: 4 | 6;
}

/** Connect errors after which the next address of the same host is worth trying. */
const NEXT_ADDRESS_ERRORS = new Set([
  "ECONNREFUSED",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EADDRNOTAVAIL",
  "ETIMEDOUT",
]);

function isNextAddressError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("code" in error && typeof error.code === "string") {
    return NEXT_ADDRESS_ERRORS.has(error.code);
  }
  return "cause" in error && isNextAddressError(error.cause);
}

/**
 * The connect step of every driver that takes a host name: resolve `host` once,
 * leave out link-local and cloud metadata addresses (refuse a host that has no
 * other), and hand `attempt` the checked addresses, IPv4 first, until one
 * accepts the connection.
 *
 * The driver must connect to `ip` and keep the original name for TLS server
 * name verification ({@link tlsServerName}).
 */
export async function withGuardedAddress<T>({
  host,
  policy = {},
  attempt,
  isUnreachable = isNextAddressError,
}: {
  host: string;
  policy?: EgressPolicy;
  attempt: (address: GuardedAddress) => Promise<T>;
  /** For a driver whose errors carry no socket code. */
  isUnreachable?: (error: unknown) => boolean;
}): Promise<T> {
  const { addresses } = await resolveAndValidateAddresses({
    host,
    denyCidrs: [
      ...(policy.denyCidrs ?? LINK_LOCAL_AND_METADATA_CIDRS),
      ...(policy.extraDenyCidrs ?? []),
    ],
    skipDenied: policy.denyCidrs === undefined,
    ...(policy.lookupFn ? { lookupFn: policy.lookupFn } : {}),
  });
  let failure: unknown;
  // IPv4 first: a driver given one address cannot race past a silent IPv6 one.
  const ordered =
    policy.denyCidrs === undefined
      ? addresses.toSorted((a, b) => a.family - b.family)
      : addresses;
  for (const { address, family } of ordered) {
    try {
      return await attempt({ ip: address, family });
    } catch (error) {
      if (!isUnreachable(error)) throw error;
      failure = error;
    }
  }
  throw failure;
}

/** The name TLS verifies when the socket dials an address: `host`, unless it is an IP. */
export function tlsServerName(host: string): string | undefined {
  return isIP(host.replaceAll(/^\[|\]$/g, "")) === 0 ? host : undefined;
}

function withTimeout<T>({
  promise,
  timeoutMs,
  what,
  onTimeout,
}: {
  promise: Promise<T>;
  timeoutMs: number;
  what: string;
  onTimeout: () => void;
}): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      onTimeout();
      reject(new Error(`${what} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(new Error(extractErrorMessage(error), { cause: error }));
      },
    );
  });
}

export interface ConnectedTcp {
  socket: Socket;
  ip: string;
  dnsMs: number;
  connectMs: number;
}

/** Open a plain TCP connection to the guard-validated address of `host`. */
export async function connectGuardedTcp({
  host,
  port,
  timeoutMs,
  policy,
}: {
  host: string;
  port: number;
  timeoutMs: number;
  policy?: EgressPolicy;
}): Promise<ConnectedTcp> {
  const resolveStarted = performance.now();
  return withGuardedAddress({
    host,
    policy: { denyCidrs: DEFAULT_EGRESS_DENY_CIDRS, ...policy },
    attempt: async ({ ip, family }) => {
      const dnsMs = Math.max(0, Math.round(performance.now() - resolveStarted));
      const started = performance.now();
      const socket = new net.Socket();
      const connected = new Promise<void>((resolve, reject) => {
        socket.once("error", reject);
        socket.connect({ host: ip, port, family }, () => {
          socket.off("error", reject);
          resolve();
        });
      });
      try {
        await withTimeout({
          promise: connected,
          timeoutMs,
          what: `Connecting to ${host}:${port}`,
          onTimeout: () => socket.destroy(),
        });
      } catch (error) {
        socket.destroy();
        throw error;
      }
      socket.setNoDelay(true);
      return {
        socket,
        ip,
        dnsMs,
        connectMs: Math.max(0, Math.round(performance.now() - started)),
      };
    },
  });
}

export interface ConnectedTls extends Omit<ConnectedTcp, "socket"> {
  socket: TLSSocket;
  tlsMs: number;
}

/**
 * Wrap an already-connected plaintext socket in TLS (the STARTTLS / STLS
 * upgrade). Detach any line reader first. A certificate the configured trust
 * rejects is a handshake that cannot complete: this rejects.
 */
export async function upgradeToTls({
  socket,
  host,
  trust = {},
  timeoutMs,
}: {
  socket: Socket;
  host: string;
  trust?: TlsTrust;
  timeoutMs: number;
}): Promise<{ socket: TLSSocket; tlsMs: number }> {
  const started = performance.now();
  const servername = sniFor({ host, servername: trust.servername });
  const secure = tls.connect({
    socket,
    ...(servername === undefined ? {} : { servername }),
    rejectUnauthorized: trust.rejectUnauthorized ?? true,
    ...(trust.ca ? { ca: trust.ca } : {}),
  });
  const handshaken = new Promise<void>((resolve, reject) => {
    secure.once("error", reject);
    secure.once("secureConnect", () => {
      secure.off("error", reject);
      resolve();
    });
  });
  try {
    await withTimeout({
      promise: handshaken,
      timeoutMs,
      what: "TLS handshake",
      onTimeout: () => secure.destroy(),
    });
  } catch (error) {
    secure.destroy();
    throw error;
  }
  return {
    socket: secure,
    tlsMs: Math.max(0, Math.round(performance.now() - started)),
  };
}

/** Open an implicit-TLS connection (SMTPS, IMAPS, POP3S, LDAPS, ...). */
export async function connectGuardedTls({
  host,
  port,
  timeoutMs,
  trust,
  policy,
}: {
  host: string;
  port: number;
  timeoutMs: number;
  trust?: TlsTrust;
  policy?: EgressPolicy;
}): Promise<ConnectedTls> {
  const tcp = await connectGuardedTcp({ host, port, timeoutMs, policy });
  const secured = await upgradeToTls({
    socket: tcp.socket,
    host,
    trust,
    timeoutMs,
  });
  return {
    socket: secured.socket,
    ip: tcp.ip,
    dnsMs: tcp.dnsMs,
    connectMs: tcp.connectMs,
    tlsMs: secured.tlsMs,
  };
}
