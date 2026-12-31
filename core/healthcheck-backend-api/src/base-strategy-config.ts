import z from "zod";
import { field } from "@checkstack/common";

/**
 * Base configuration schema that all strategy configs should extend.
 * Provides the required `timeout` field with a sensible default.
 *
 * @example
 * ```typescript
 * const myConfigSchema = baseStrategyConfigSchema.extend({
 *   host: z.string().describe("Server hostname"),
 *   port: z.number().default(22),
 * });
 * ```
 */
export const baseStrategyConfigSchema = z.object({
  // A friendly duration input (5s / 10s / 30s / 1m, a value and a unit): the
  // bounds are shown once by the input itself, never as raw milliseconds.
  // Titled by scope: a check item can carry its own, shorter timeout
  // ("Request timeout", "Script timeout"), and two bare "Timeout" fields
  // side by side read as a duplicate.
  timeout: field
    .duration({
      label: "Check timeout",
      description: "How long the whole check may take before it counts as failed.",
      storedAs: "ms",
      presets: ["5s", "10s", "30s", "1m"],
      min: "100ms",
      max: "10m",
      integer: true,
    })
    .default(30_000),
});

/**
 * Base config type that all strategy configs must satisfy.
 */
export type BaseStrategyConfig = z.infer<typeof baseStrategyConfigSchema>;
