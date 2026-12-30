import {
  LINK_LOCAL_AND_METADATA_CIDRS,
  SsrfBlockedError,
} from "@checkstack/backend-api";
import { resolveGuardedTarget } from "@checkstack/net-probe-utils";
import { randomInt } from "node:crypto";
import * as dgram from "node:dgram";
import { lookup } from "node:dns/promises";
import * as net from "node:net";
import dnsPacket, { type Answer } from "dns-packet";
import { z } from "zod";
import { extractErrorMessage } from "@checkstack/common";

/**
 * A minimal DNS wire client for the two things `node:dns` cannot do: read the
 * header flags of a response (the resolver's DNSSEC `AD` bit) and ask one
 * SPECIFIC server without recursion (authoritative consistency checks).
 *
 * UDP first, TCP when the answer is truncated. Never throws for a DNS answer
 * (NXDOMAIN, SERVFAIL, an empty NOERROR): those are returned as `rcode` so the
 * caller can expose them as metrics. It only throws when no answer arrived
 * (timeout, connection refused), the transport-failure case.
 */

/** dns-packet adds the response code at runtime; its typings omit it. */
const rcodeSchema = z.object({ rcode: z.string() });

export type RawRecordType =
  | "A"
  | "AAAA"
  | "CNAME"
  | "MX"
  | "TXT"
  | "NS"
  | "SOA"
  | "SRV"
  | "CAA"
  | "PTR";

export interface DnsServerAddress {
  host: string;
  port: number;
}

export interface RawDnsAnswer {
  /** Answer records of the asked type, rendered as the lookup collector does. */
  values: string[];
  /** DNS response code: `NOERROR`, `NXDOMAIN`, `SERVFAIL`, `REFUSED`, ... */
  rcode: string;
  /** `AA`: the answering server is authoritative for the zone. */
  authoritative: boolean;
  /** `AD`: the resolver says every record in the answer passed DNSSEC validation. */
  authenticatedData: boolean;
  responseMs: number;
}

export type RawDnsQuery = (request: {
  server: DnsServerAddress;
  name: string;
  type: RawRecordType;
  /** Ask the server to recurse (resolver) or not (authoritative server). */
  recursionDesired: boolean;
  /** Set the EDNS0 `DO` bit and the query `AD` bit so the resolver reports validation. */
  dnssec: boolean;
  timeoutMs: number;
}) => Promise<RawDnsAnswer>;

/**
 * Parse `host`, `host:port`, `[v6]:port` or a bare IPv6 literal. The port
 * defaults to 53.
 */
export function parseServerAddress({
  value,
}: {
  value: string;
}): DnsServerAddress {
  const trimmed = value.trim();
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(trimmed);
  if (bracketed) {
    return { host: bracketed[1], port: bracketed[2] ? Number(bracketed[2]) : 53 };
  }
  // More than one colon and no brackets: a bare IPv6 literal.
  if ((trimmed.match(/:/g) ?? []).length > 1) {
    return { host: trimmed, port: 53 };
  }
  const hostPort = /^(.+?):(\d+)$/.exec(trimmed);
  if (hostPort) return { host: hostPort[1], port: Number(hostPort[2]) };
  return { host: trimmed, port: 53 };
}

/** The form `Resolver.setServers` takes: the address, with the port only when it is not 53. */
export function formatServerAddress({ server }: { server: DnsServerAddress }): string {
  if (server.port === 53) return server.host;
  return net.isIPv6(server.host)
    ? `[${server.host}]:${server.port}`
    : `${server.host}:${server.port}`;
}

/** Render one answer's rdata the way the lookup collector shows values. */
export function formatAnswerData({ answer }: { answer: Answer }): string | undefined {
  switch (answer.type) {
    case "A":
    case "AAAA":
    case "CNAME":
    case "NS":
    case "PTR": {
      return answer.data;
    }
    case "MX": {
      return `${answer.data.preference} ${answer.data.exchange}`;
    }
    case "TXT": {
      const chunks = Array.isArray(answer.data) ? answer.data : [answer.data];
      return chunks
        .map((chunk) => (typeof chunk === "string" ? chunk : chunk.toString("utf8")))
        .join("");
    }
    case "SOA": {
      const soa = answer.data;
      return `${soa.mname} ${soa.rname} ${soa.serial} ${soa.refresh} ${soa.retry} ${soa.expire} ${soa.minimum}`;
    }
    case "SRV": {
      const srv = answer.data;
      return `${srv.priority} ${srv.weight} ${srv.port} ${srv.target}`;
    }
    case "CAA": {
      const caa = answer.data;
      return `${caa.flags ?? 0} ${caa.tag} "${caa.value}"`;
    }
    default: {
      return undefined;
    }
  }
}

function buildQuery({
  name,
  type,
  recursionDesired,
  dnssec,
}: {
  name: string;
  type: RawRecordType;
  recursionDesired: boolean;
  dnssec: boolean;
}): { id: number; packet: Buffer } {
  const id = randomInt(0x1_00_00);
  let flags = recursionDesired ? dnsPacket.RECURSION_DESIRED : 0;
  // The AD bit in a QUERY (RFC 6840 5.7) says "I understand authenticated data".
  if (dnssec) flags |= dnsPacket.AUTHENTIC_DATA;
  const packet = dnsPacket.encode({
    type: "query",
    id,
    flags,
    questions: [{ type, name }],
    additionals: [
      {
        type: "OPT",
        name: ".",
        udpPayloadSize: 1232,
        extendedRcode: 0,
        ednsVersion: 0,
        flags: dnssec ? dnsPacket.DNSSEC_OK : 0,
        flag_do: dnssec,
        options: [],
      },
    ],
  });
  return { id, packet };
}

function timeoutError({ server }: { server: DnsServerAddress }): Error {
  return new Error(`DNS query to ${server.host}:${server.port} timed out`);
}

/** Resolves a name server given by name, through the system resolver. */
export type LookupHost = (host: string) => Promise<{ address: string }>;

/**
 * The address to ask: an IPv4 one when the name has any. Many hosts, containers
 * above all, resolve IPv6 addresses without having a route to them.
 */
export function preferIpv4<T extends { address: string }>(addresses: readonly T[]): T | undefined {
  return addresses.find(({ address }) => net.isIPv4(address)) ?? addresses[0];
}

const systemLookup: LookupHost = async (host) => {
  const found = preferIpv4(await lookup(host, { all: true }));
  if (!found) throw new Error("it has no address");
  return found;
};

/**
 * The server with an IP address: a name is looked up first, within the time the
 * query may take, so no socket is open while the lookup is still running.
 */
export async function resolveServer({
  server,
  timeoutMs,
  lookupHost = systemLookup,
}: {
  server: DnsServerAddress;
  timeoutMs: number;
  lookupHost?: LookupHost;
}): Promise<DnsServerAddress> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Looked up once, checked against the egress denylist and then used as is.
    const { ip } = await Promise.race([
      resolveGuardedTarget({
        host: server.host,
        policy: {
          // Port 53 only speaks DNS, so it can read nothing from a metadata
          // service, and local resolvers live on link-local addresses.
          denyCidrs: server.port === 53 ? [] : LINK_LOCAL_AND_METADATA_CIDRS,
          lookupFn: async (host) => {
            const { address } = await lookupHost(host);
            return [{ address, family: net.isIP(address) }];
          },
        },
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("the lookup timed out")), timeoutMs);
      }),
    ]);
    return { host: ip, port: server.port };
  } catch (error) {
    if (error instanceof SsrfBlockedError) throw error;
    // A new error on purpose: the lookup's own code (`ENOTFOUND`) would read as
    // "the checked name has no records".
    throw new Error(
      `Could not find the address of name server ${server.host}: ${extractErrorMessage(error)}`,
    );
  } finally {
    clearTimeout(timer);
  }
}

function udpExchange({
  server,
  packet,
  timeoutMs,
}: {
  server: DnsServerAddress;
  packet: Buffer;
  timeoutMs: number;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket(net.isIPv6(server.host) ? "udp6" : "udp4");
    // The timer, an error, a message and the send callback can all still fire
    // after another one ended the exchange, and closing a closed socket throws
    // inside a callback no caller can catch. The first one wins.
    let settled = false;
    const settle = (finish: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.close();
      finish();
    };
    const fail = (error: Error) => settle(() => reject(error));
    const timer = setTimeout(() => fail(timeoutError({ server })), timeoutMs);
    socket.on("error", fail);
    socket.on("message", (message) => settle(() => resolve(message)));
    try {
      socket.send(packet, server.port, server.host, (error) => {
        if (error) fail(error);
      });
    } catch (error) {
      // An unusable port or address is refused synchronously.
      fail(new Error(extractErrorMessage(error)));
    }
  });
}

function tcpExchange({
  server,
  packet,
  timeoutMs,
}: {
  server: DnsServerAddress;
  packet: Buffer;
  timeoutMs: number;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: server.host, port: server.port });
    const chunks: Buffer[] = [];
    let received = 0;
    const fail = (error: Error) => {
      socket.destroy();
      reject(error);
    };
    socket.setTimeout(timeoutMs, () => fail(timeoutError({ server })));
    socket.on("error", fail);
    socket.on("connect", () => {
      const prefix = Buffer.alloc(2);
      prefix.writeUInt16BE(packet.length, 0);
      socket.write(Buffer.concat([prefix, packet]));
    });
    socket.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      received += chunk.length;
      const all = Buffer.concat(chunks, received);
      if (all.length >= 2 && all.length >= all.readUInt16BE(0) + 2) {
        socket.destroy();
        resolve(all.subarray(2, 2 + all.readUInt16BE(0)));
      }
    });
    socket.on("close", () => fail(new Error("DNS connection closed before a full answer")));
  });
}

function decodeAnswer({
  message,
  id,
  type,
  responseMs,
}: {
  message: Buffer;
  id: number;
  type: RawRecordType;
  responseMs: number;
}): { answer: RawDnsAnswer; truncated: boolean } {
  const response = dnsPacket.decode(message);
  if (response.id !== id) {
    throw new Error("DNS response id did not match the query");
  }
  const values = (response.answers ?? [])
    .filter((entry) => entry.type === type)
    .map((entry) => formatAnswerData({ answer: entry }))
    .filter((value): value is string => value !== undefined);
  return {
    truncated: response.flag_tc,
    answer: {
      values,
      rcode: rcodeSchema.safeParse(response).data?.rcode ?? "NOERROR",
      authoritative: response.flag_aa,
      authenticatedData: response.flag_ad,
      responseMs,
    },
  };
}

/** The real wire query: UDP, then TCP when the answer was truncated. */
export const queryDns: RawDnsQuery = async ({
  server: requested,
  name,
  type,
  recursionDesired,
  dnssec,
  timeoutMs,
}) => {
  const deadline = performance.now() + timeoutMs;
  const server = await resolveServer({ server: requested, timeoutMs });
  const remaining = () => Math.max(1, Math.round(deadline - performance.now()));
  const { id, packet } = buildQuery({ name, type, recursionDesired, dnssec });
  const started = performance.now();
  try {
    const udp = await udpExchange({ server, packet, timeoutMs: remaining() });
    const decoded = decodeAnswer({
      message: udp,
      id,
      type,
      responseMs: Math.round(performance.now() - started),
    });
    if (!decoded.truncated) return decoded.answer;
    const tcp = await tcpExchange({ server, packet, timeoutMs: remaining() });
    return decodeAnswer({
      message: tcp,
      id,
      type,
      responseMs: Math.round(performance.now() - started),
    }).answer;
  } catch (error) {
    throw new Error(extractErrorMessage(error));
  }
};

/** `192.0.2.1` -> `1.2.0.192.in-addr.arpa`; IPv6 -> nibble `ip6.arpa` form. */
export function toReverseName({ address }: { address: string }): string | undefined {
  if (net.isIPv4(address)) {
    return `${address.split(".").toReversed().join(".")}.in-addr.arpa`;
  }
  if (net.isIPv6(address)) {
    const [head, tail] = address.includes("::")
      ? address.split("::")
      : [address, ""];
    const headGroups = head ? head.split(":") : [];
    const tailGroups = tail ? tail.split(":") : [];
    const missing = 8 - headGroups.length - tailGroups.length;
    const groups = [
      ...headGroups,
      ...Array.from({ length: address.includes("::") ? missing : 0 }, () => "0"),
      ...tailGroups,
    ];
    const nibbles = groups.map((group) => group.padStart(4, "0")).join("");
    return `${[...nibbles].toReversed().join(".")}.ip6.arpa`;
  }
  return undefined;
}
