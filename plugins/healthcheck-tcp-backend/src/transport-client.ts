import {
  defineTransportPlugin,
  type TransportClient,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * TCP connection request.
 */
export interface TcpConnectRequest {
  /** Action type */
  type: "connect" | "read";
  /** Timeout for banner read (optional) */
  timeout?: number;
}

/**
 * TCP connection result.
 */
export interface TcpConnectResult {
  connected: boolean;
  banner?: string;
  error?: string;
}

/**
 * TCP transport client for connection checks.
 */
export type TcpTransportClient = TransportClient<
  TcpConnectRequest,
  TcpConnectResult
>;

/**
 * The TCP strategy plugin, typed by its transport client. Collectors list it in
 * `supportedPlugins`; the strategy declares it as its `transport`.
 */
export const tcpTransportPlugin = defineTransportPlugin<TcpTransportClient>({
  pluginMetadata,
});
