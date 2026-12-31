import { configNumber } from "@checkstack/common";

/**
 * Shared timeout field for outbound HTTP requests (webhooks, integration
 * deliveries, inline scripts). Standardizes bounds and default across plugins
 * so operators see a consistent UX in the config UI.
 *
 * Bounds: `1_000ms` to `60_000ms`, default `10_000ms`.
 *
 * @example
 * ```typescript
 * const provider = z.object({
 *   url: configString({}).url(),
 *   timeout: requestTimeoutMs().describe("Request timeout in milliseconds"),
 * });
 * ```
 */
export function requestTimeoutMs() {
  return configNumber({}).min(1000).max(60_000).default(10_000);
}
