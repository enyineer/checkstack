import { defineTransportPlugin, type TransportClient } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * gRPC health check request.
 */
export interface GrpcHealthRequest {
  service: string;
}

/**
 * gRPC health check response.
 */
export interface GrpcHealthResponse {
  status: "UNKNOWN" | "SERVING" | "NOT_SERVING" | "SERVICE_UNKNOWN";
  error?: string;
}

/**
 * gRPC transport client for health checks.
 */
export type GrpcTransportClient = TransportClient<
  GrpcHealthRequest,
  GrpcHealthResponse
>;

/**
 * The gRPC strategy plugin, typed by its transport client. Collectors list
 * it in `supportedPlugins`; the strategy declares it as its `transport`.
 */
export const grpcTransportPlugin = defineTransportPlugin<GrpcTransportClient>({
  pluginMetadata,
});
