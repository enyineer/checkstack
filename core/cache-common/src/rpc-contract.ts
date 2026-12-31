import {
  connectionTestResultSchema,
  createClientDefinition,
  proc,
} from "@checkstack/common";
import { z } from "zod";
import { cacheAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  CachePluginDtoSchema,
  CacheConfigurationDtoSchema,
  UpdateCacheConfigurationSchema,
  TestCacheConnectionInputSchema,
  CacheRuntimeStatsSchema,
  ListCacheEntriesInputSchema,
  ListCacheEntriesResultSchema,
} from "./schemas";

/**
 * Cache RPC Contract with access metadata.
 */
export const cacheContract = {
  // Cache plugin queries - Read access
  getPlugins: proc({
    ai: {
      label: "List cache backends",
      effect: "read",
      description:
        "List the available cache backends (in-memory, Redis) with their config schemas.",
    },
    userType: "authenticated",
    access: [cacheAccess.settings.read],
  }).output(z.array(CachePluginDtoSchema)),

  getConfiguration: proc({
    ai: {
      label: "Get cache configuration",
      effect: "read",
      description:
        "Get the active cache backend and its configuration, with secrets redacted.",
    },
    userType: "authenticated",
    access: [cacheAccess.settings.read],
  }).output(CacheConfigurationDtoSchema),

  // Cache configuration updates - Manage access
  updateConfiguration: proc({
    ai: {
      label: "Update cache configuration",
      effect: "mutate",
      description:
        "Switch the cache backend or change its configuration. Read {{tool:cache.getConfiguration}} first.",
    },
    userType: "authenticated",
    access: [cacheAccess.settings.manage],
  })
    .route({ method: "PATCH" })
    .input(UpdateCacheConfigurationSchema)
    .output(CacheConfigurationDtoSchema),

  // Test a candidate backend without saving it - Manage access (it connects)
  testConnection: proc({
    docs: {
      summary: "Test cache settings before saving them",
      sideEffects: ["Contacts the configured or given address; nothing is stored."],
    },
    ai: {
      label: "Test cache connection",
      effect: "mutate",
      description:
        "Check that a cache backend can be reached with a candidate configuration, without saving it. Use it before {{tool:cache.updateConfiguration}}.",
    },
    userType: "authenticated",
    access: [cacheAccess.settings.manage],
  })
    .input(TestCacheConnectionInputSchema)
    .output(connectionTestResultSchema),

  // Cache runtime stats - Read access
  getRuntimeStats: proc({
    ai: {
      label: "Get cache statistics",
      effect: "read",
      description:
        "Get cache runtime statistics such as hits, misses and entry counts.",
    },
    userType: "authenticated",
    access: [cacheAccess.settings.read],
  }).output(CacheRuntimeStatsSchema),

  // List cache entries (without values) - Read access. Backends without an
  // affordable enumeration path return `supported: false`.
  listEntries: proc({
    ai: {
      label: "List cache entries",
      effect: "read",
      description:
        "List cache entries (keys and metadata, no values) when the backend supports enumeration; reports unsupported otherwise.",
    },
    userType: "authenticated",
    access: [cacheAccess.settings.read],
  })
    .input(ListCacheEntriesInputSchema)
    .output(ListCacheEntriesResultSchema),
};

// Export client definition for type-safe forPlugin usage
export const CacheApi = createClientDefinition({ plugin: pluginMetadata, contract: cacheContract });
