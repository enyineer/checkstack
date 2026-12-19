import {
  defineTransportPlugin,
  type TransportClient,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * DNS lookup request.
 */
export interface DnsLookupRequest {
  hostname: string;
  recordType: "A" | "AAAA" | "CNAME" | "MX" | "TXT" | "NS";
}

/**
 * DNS lookup result.
 */
export interface DnsLookupResult {
  values: string[];
  error?: string;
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
