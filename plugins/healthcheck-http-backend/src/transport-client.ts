import {
  defineTransportPlugin,
  type TransportClient,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import type { TransportTimings } from "@checkstack/healthcheck-backend-api";

/**
 * HTTP request configuration.
 */
export interface HttpRequest {
  url: string;
  method: "GET" | "POST" | "PUT" | "DELETE" | "HEAD";
  headers?: Record<string, string>;
  body?: string;
  timeout?: number;
}

/**
 * HTTP response result.
 */
export interface HttpResponse {
  statusCode: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  /** Exact size of the response body in bytes (past the memory cap too). */
  bodyBytes?: number;
  /** True when the body exceeded the 5 MiB memory cap and was cut. */
  bodyTruncated?: boolean;
  contentType?: string;
  /**
   * Structured transport timing breakdown for this request (DNS / connect /
   * TLS / wait / transfer), populated by the instrumented node-http client.
   * Absent if the request never produced socket events.
   */
  timings?: TransportTimings;
}

/**
 * HTTP transport client for collector execution.
 * Each exec() performs a fresh HTTP request.
 */
export type HttpTransportClient = TransportClient<HttpRequest, HttpResponse>;

/**
 * The HTTP strategy plugin, typed by its transport client. Collectors list
 * it in `supportedPlugins`; the strategy declares it as its `transport`.
 */
export const httpTransportPlugin = defineTransportPlugin<HttpTransportClient>({
  pluginMetadata,
});
