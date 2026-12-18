import z from "zod";
import { configNumber, MAX_TIMEOUT_MS } from "@checkstack/backend-api";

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
  timeout: configNumber({})
    .int()
    .min(100)
    .max(MAX_TIMEOUT_MS)
    .default(30_000)
    .describe(
      "How long the whole check may take before it counts as failed, in milliseconds (100 to 600000, default 30000)",
    )
    // Titled by scope: a check item can carry its own, shorter timeout
    // ("Request timeout", "Script timeout"), and two bare "Timeout" fields
    // side by side read as a duplicate.
    .meta({ title: "Check timeout" }),
});

/**
 * Base config type that all strategy configs must satisfy.
 */
export type BaseStrategyConfig = z.infer<typeof baseStrategyConfigSchema>;
