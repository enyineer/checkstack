import {
  defineTransportPlugin,
  type TransportClient,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Ping request.
 */
export interface PingRequest {
  host: string;
  count: number;
  timeout: number;
  /** Address family: `auto` follows the host (IPv6 literal => IPv6). */
  ipVersion?: "auto" | "4" | "6";
}

/**
 * Ping result.
 */
export interface PingResult {
  packetsSent: number;
  packetsReceived: number;
  packetLoss: number;
  minLatency?: number;
  avgLatency?: number;
  maxLatency?: number;
  error?: string;
}

/**
 * Ping transport client for ICMP checks.
 */
export type PingTransportClient = TransportClient<PingRequest, PingResult>;

/**
 * The Ping strategy plugin, typed by its transport client. Collectors list
 * it in `supportedPlugins`; the strategy declares it as its `transport`.
 */
export const pingTransportPlugin = defineTransportPlugin<PingTransportClient>({
  pluginMetadata,
});
