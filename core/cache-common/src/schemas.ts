import { z } from "zod";
import { registryMetaDtoSchema } from "@checkstack/common";

/**
 * What a cache backend declares about itself (mirrors `CacheCapabilities` in
 * `@checkstack/cache-api`). The settings page decides what to warn about and
 * what to show from these flags, never from a backend's id.
 */
export const CacheCapabilitiesSchema = z.object({
  distributed: z
    .boolean()
    .describe("Every replica shares one cache. False means one instance only."),
  persistent: z.boolean().describe("Cached values survive a restart."),
  stats: z.boolean().describe("The backend reports runtime statistics."),
  listEntries: z.boolean().describe("The backend can list its entries."),
});

export type CacheCapabilitiesDto = z.infer<typeof CacheCapabilitiesSchema>;

/**
 * DTO for cache plugin information: the shared registry metadata (label,
 * description, icon, ...) with the backend's declared capabilities.
 */
export const CachePluginDtoSchema = registryMetaDtoSchema
  .omit({ capabilities: true })
  .extend({
    capabilities: CacheCapabilitiesSchema,
    /** The backend a fresh install starts on. */
    isDefault: z.boolean(),
    configVersion: z.number(),
    configSchema: z.record(z.string(), z.unknown()),
  });

export type CachePluginDto = z.infer<typeof CachePluginDtoSchema>;

/**
 * Where the active backend stands: `unavailable` when its plugin is not
 * installed (uninstalled), with the reason shown to the operator.
 */
export const CacheBackendStatusSchema = z.enum(["active", "unavailable"]);

/**
 * DTO for current cache configuration
 */
export const CacheConfigurationDtoSchema = z.object({
  pluginId: z.string(),
  config: z.record(z.string(), z.unknown()),
  status: CacheBackendStatusSchema,
  unavailableReason: z.string().optional(),
  /**
   * The secrets of `config` that hold a stored value, as dotted paths. `config`
   * itself never contains them; saving with one left blank keeps it.
   */
  storedSecretFields: z.array(z.string()),
});

/**
 * Input of `testConnection`: a candidate backend and config, tested without
 * saving it.
 */
export const TestCacheConnectionInputSchema = z.object({
  pluginId: z
    .string()
    .min(1)
    .max(200)
    .describe("ID of the cache plugin to test, from cache.getPlugins."),
  config: z
    .record(z.string(), z.unknown())
    .describe("Candidate configuration, shaped by the plugin's config schema."),
});

/**
 * Schema for updating cache configuration
 */
export const UpdateCacheConfigurationSchema = z.object({
  pluginId: z
    .string()
    .min(1)
    .max(200)
    .describe("ID of the cache plugin to use, from cache.getPlugins."),
  config: z
    .record(z.string(), z.unknown())
    .describe("Plugin-specific configuration, shaped by the plugin's config schema."),
});

/**
 * Scope of a cache stats response: `"instance"` if the figures reflect just
 * the local process, `"cluster"` if they're shared across the deployment.
 */
export const CacheStatsScopeSchema = z.enum(["instance", "cluster"]);

/**
 * Runtime stats DTO for the Infrastructure UI.
 *
 * Each numeric field is nullable to signal "backend can't report it cheaply".
 * `pluginId` is the id of the active cache backend (`memory`, `redis`) at read
 * time: a registry entry of `getPlugins`, not a plugin id. `scope` lets the
 * UI warn the operator when in-memory backends are running with horizontal
 * scaling.
 */
export const CacheRuntimeStatsSchema = z.object({
  pluginId: z
    .string()
    .describe("The active cache backend: the `id` of an entry of cache.getPlugins."),
  keyCount: z.number().int().nonnegative().nullable(),
  sizeBytes: z.number().int().nonnegative().nullable(),
  hits: z.number().int().nonnegative().nullable(),
  misses: z.number().int().nonnegative().nullable(),
  scope: CacheStatsScopeSchema,
});

export type CacheRuntimeStats = z.infer<typeof CacheRuntimeStatsSchema>;

export const CacheEntrySummaryDtoSchema = z.object({
  key: z.string(),
  byteSize: z.number().int().nonnegative(),
  expiresAt: z.coerce.date().nullable(),
});

export type CacheEntrySummaryDto = z.infer<typeof CacheEntrySummaryDtoSchema>;

export const ListCacheEntriesInputSchema = z.object({
  offset: z
    .number()
    .int()
    .nonnegative()
    .max(1_000_000)
    .default(0)
    .describe("Number of entries to skip."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(200)
    .default(50)
    .describe("Maximum number of entries to return."),
  sortBy: z
    .enum(["biggest", "newest"])
    .default("biggest")
    .describe("Order entries by byte size or by creation time."),
});

/**
 * Response DTO for `listEntries`. `supported` is `false` when the active
 * cache backend doesn't implement entry enumeration; the UI shows a
 * "Listing not supported by this backend" message in that case.
 *
 * `total` is nullable so backends that can't compute it cheaply (some
 * remote caches) can still paginate using `hasMore`.
 */
export const ListCacheEntriesResultSchema = z.object({
  supported: z.boolean(),
  items: z.array(CacheEntrySummaryDtoSchema),
  total: z.number().int().nonnegative().nullable(),
  hasMore: z.boolean(),
});
