import {
  defineTransportPlugin,
  type TransportClient,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/** Record types the DNS check can look up. */
export type DnsRecordType =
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

/**
 * DNS request. `action` defaults to `lookup`; `consistency` asks every
 * authoritative nameserver of the zone directly.
 */
export interface DnsLookupRequest {
  action?: "lookup" | "consistency";
  hostname: string;
  recordType: DnsRecordType;
  /** Lookup only: ask this server (`host[:port]`) instead of the connection's. */
  nameserver?: string;
  /** Lookup only: also ask the resolver for its DNSSEC `AD` flag. */
  dnssec?: boolean;
  /** Consistency only: the zone whose nameservers are queried (default: discovered). */
  zone?: string;
  /** Consistency only: explicit `host[:port]` list instead of NS discovery. */
  nameservers?: string[];
}

/** What one authoritative nameserver answered (consistency). */
export interface DnsNameserverAnswer {
  /** The NS host name (or the address when given explicitly). */
  nameserver: string;
  address: string;
  /** Sorted answer values; empty for NXDOMAIN / NODATA / an unreachable server. */
  values: string[];
  /** DNS response code. Unset when the server could not be reached. */
  rcode?: string;
  authoritative?: boolean;
  responseMs?: number;
  /** Set only when no answer arrived (timeout, connection refused). */
  error?: string;
}

export interface DnsConsistencyDetail {
  zone: string;
  nameservers: DnsNameserverAnswer[];
}

/**
 * DNS lookup result.
 */
export interface DnsLookupResult {
  values: string[];
  error?: string;
  /** Lookup with `dnssec`: the resolver's `AD` flag for the answer. */
  authenticatedData?: boolean;
  /** Present for the `consistency` action. */
  consistency?: DnsConsistencyDetail;
}

/**
 * DNS transport client for record lookups.
 */
export type DnsTransportClient = TransportClient<
  DnsLookupRequest,
  DnsLookupResult
>;

/**
 * The DNS strategy plugin, typed by its transport client. Collectors list
 * it in `supportedPlugins`; the strategy declares it as its `transport`.
 */
export const dnsTransportPlugin = defineTransportPlugin<DnsTransportClient>({
  pluginMetadata,
});
