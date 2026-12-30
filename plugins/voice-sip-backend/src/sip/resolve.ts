/**
 * Where to send SIP for a configured provider address (the parts of RFC 3263
 * that matter for a client with a fixed transport):
 *
 * - an IP address is used as it is;
 * - a port other than 5060 was set on purpose, so no SRV lookup: A/AAAA only;
 * - otherwise the SRV records of `_sip._udp.<host>` / `_sip._tcp.<host>`,
 *   ordered by priority and weight (RFC 2782), each target resolved to its
 *   addresses; without SRV records, the addresses of the host itself.
 *
 * Every address, typed or out of DNS, is checked against the link-local and
 * cloud metadata ranges, so neither a setting nor a DNS answer can point
 * Checkstack there. Private addresses (a PBX in the local network) are allowed.
 */
import {
  findBlockingCidr,
  LINK_LOCAL_AND_METADATA_CIDRS,
} from "@checkstack/backend-api";
import { lookup, resolveSrv } from "node:dns/promises";
import { isIP } from "node:net";
import type { SipTransportKind } from "./transport";

export interface SrvAnswer {
  name: string;
  port: number;
  priority: number;
  weight: number;
}

/** The DNS questions the resolver asks (injectable for tests). */
export interface SipDns {
  resolveSrv: (name: string) => Promise<SrvAnswer[]>;
  lookup: (host: string) => Promise<Array<{ address: string; family: number }>>;
}

export const systemDns: SipDns = {
  resolveSrv: (name) => resolveSrv(name),
  lookup: (host) => lookup(host, { all: true }),
};

/** One address a request can be sent to. */
export interface SipCandidate {
  address: string;
  family: 4 | 6;
  port: number;
}

export const DEFAULT_SIP_PORT = 5060;
/** A provider with more addresses than this gets the first ones only. */
export const MAX_CANDIDATES = 4;
const SRV_TIMEOUT_MS = 3000;
const LOOKUP_TIMEOUT_MS = 4000;

/** The provider address cannot be used. The message is meant for the user. */
export class SipResolveError extends Error {
  constructor(
    message: string,
    /** `setup`: the typed address cannot be used; `lookup`: it cannot be found. */
    readonly kind: "setup" | "lookup",
  ) {
    super(message);
  }
}

function withTimeout<T>({
  promise,
  ms,
}: {
  promise: Promise<T>;
  ms: number;
}): Promise<T> {
  const { promise: timedOut, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => reject(new Error("DNS timeout")), ms);
  return Promise.race([promise, timedOut]).finally(() => clearTimeout(timer));
}

/** RFC 2782: by priority, and by weighted chance within one priority. */
export function orderSrv({
  records,
  random = Math.random,
}: {
  records: readonly SrvAnswer[];
  random?: () => number;
}): SrvAnswer[] {
  const ordered: SrvAnswer[] = [];
  const priorities = [...new Set(records.map((record) => record.priority))];
  for (const priority of priorities.toSorted((a, b) => a - b)) {
    // Weight 0 goes first, so that it keeps a small chance of being picked.
    const group = records
      .filter((record) => record.priority === priority)
      .toSorted((a, b) => Number(a.weight !== 0) - Number(b.weight !== 0));
    while (group.length > 0) {
      const total = group.reduce((sum, record) => sum + record.weight, 0);
      const pick = Math.floor(random() * (total + 1));
      let running = 0;
      const index = group.findIndex((record) => {
        running += record.weight;
        return running >= pick;
      });
      ordered.push(...group.splice(Math.max(index, 0), 1));
    }
  }
  return ordered;
}

const isBlocked = (address: string) =>
  findBlockingCidr({
    ip: address,
    denyCidrs: LINK_LOCAL_AND_METADATA_CIDRS,
  }) !== null;

const blockedMessage = (host: string) =>
  `${host} points to a link-local or cloud metadata address, which Checkstack does not connect to. Check the provider address.`;

const isRootTarget = (name: string) => name === "" || name === ".";

/** The addresses of one name, without the refused ones. */
async function addressesOf({
  host,
  port,
  dns,
}: {
  host: string;
  port: number;
  dns: SipDns;
}): Promise<{ candidates: SipCandidate[]; refused: boolean }> {
  const answers = await withTimeout({
    promise: dns.lookup(host),
    ms: LOOKUP_TIMEOUT_MS,
  }).catch(() => []);
  const allowed = answers.filter(({ address }) => !isBlocked(address));
  return {
    refused: allowed.length < answers.length,
    candidates: allowed.map(({ address }) => ({
      address,
      family: isIP(address) === 6 ? 6 : 4,
      port,
    })),
  };
}

/**
 * The addresses to try for a provider, best first; never empty. Throws
 * {@link SipResolveError} when there is none.
 */
export async function resolveSipCandidates({
  host,
  port,
  transport,
  dns = systemDns,
  random,
}: {
  host: string;
  port: number;
  transport: SipTransportKind;
  dns?: SipDns;
  random?: () => number;
}): Promise<SipCandidate[]> {
  const literal = isIP(host);
  if (literal !== 0) {
    if (isBlocked(host)) throw new SipResolveError(blockedMessage(host), "setup");
    return [{ address: host, family: literal === 6 ? 6 : 4, port }];
  }
  const name = host.replace(/\.$/, "");
  const records =
    port === DEFAULT_SIP_PORT
      ? await withTimeout({
          promise: dns.resolveSrv(`_sip._${transport}.${name}`),
          ms: SRV_TIMEOUT_MS,
        }).catch(() => [])
      : [];
  const usable = records.filter((record) => !isRootTarget(record.name));
  if (records.length > 0 && usable.length === 0) {
    const other = transport === "udp" ? "TCP" : "UDP";
    throw new SipResolveError(
      `${host} says that it does not offer SIP over ${transport.toUpperCase()}. Set the connection type to ${other}, or ask your provider for the server address to use.`,
      "setup",
    );
  }
  const targets =
    usable.length > 0
      ? orderSrv({ records: usable, random }).slice(0, MAX_CANDIDATES)
      : [{ name: host, port }];
  const resolved = await Promise.all(
    targets.map((target) =>
      addressesOf({ host: target.name, port: target.port, dns }),
    ),
  );
  const candidates = resolved
    .flatMap((entry) => entry.candidates)
    .slice(0, MAX_CANDIDATES);
  if (candidates.length > 0) return candidates;
  if (resolved.some((entry) => entry.refused)) {
    throw new SipResolveError(blockedMessage(host), "setup");
  }
  const named =
    usable.length > 0
      ? `The servers listed for ${host} (${targets.map((target) => target.name).join(", ")}) have no address.`
      : `There is no address for ${host}.`;
  throw new SipResolveError(
    `${named} Check the spelling. Some providers, often internet providers, only answer their own DNS servers: forward that name to the provider's DNS servers, or enter the server's IP address as Provider address and the name as Provider domain.`,
    "lookup",
  );
}
