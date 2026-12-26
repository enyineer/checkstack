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
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";
  headers?: Record<string, string>;
  body?: string;
  timeout?: number;
  /**
   * `"follow"` (default) follows redirects through the guarded follower.
   * `"manual"` returns the first 3xx as-is, so a multi-step caller can apply
   * its own cookie jar and credential rules per hop; every hop it then issues
   * goes through this same guarded `exec`.
   */
  redirect?: "follow" | "manual";
  /**
   * Send the strategy's configured Authorization header (default `true`). A
   * multi-step caller passes `false` for any origin other than the flow's own.
   */
  strategyAuth?: boolean;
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
  /** SHA-256 (hex) of the WHOLE body, past the memory cap included. */
  bodySha256?: string;
  /** Every `Set-Cookie` value of the response (the header map joins them). */
  setCookies?: string[];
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
