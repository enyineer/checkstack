import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";
import { cacheAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  CachePluginDtoSchema,
  CacheConfigurationDtoSchema,
  UpdateCacheConfigurationSchema,
  CacheRuntimeStatsSchema,
  ListCacheEntriesInputSchema,
  ListCacheEntriesResultSchema,
} from "./schemas";

/**
 * Cache RPC Contract with access metadata.
 * Mirrors queue contract structure.
 */
export const cacheContract = {
  // Cache plugin queries - Read access
  getPlugins: proc({
    ai: {
      effect: "read",
      description:
        "List the available cache backends (in-memory, Redis) with their config schemas.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [cacheAccess.settings.read],
  }).output(z.array(CachePluginDtoSchema)),

  getConfiguration: proc({
    ai: {
      effect: "read",
      description:
        "Get the active cache backend and its configuration, with secrets redacted.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [cacheAccess.settings.read],
  }).output(CacheConfigurationDtoSchema),

  // Cache configuration updates - Manage access
  updateConfiguration: proc({
    ai: {
      effect: "mutate",
      description:
        "Switch the cache backend or change its configuration. Read {{tool:cache.getConfiguration}} first.",
    },
    operationType: "mutation",
    userType: "authenticated",
    access: [cacheAccess.settings.manage],
  })
    .route({ method: "PATCH" })
    .input(UpdateCacheConfigurationSchema)
    .output(CacheConfigurationDtoSchema),

  // Cache runtime stats - Read access
  getRuntimeStats: proc({
    ai: {
      effect: "read",
      description:
        "Get cache runtime statistics such as hits, misses and entry counts.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [cacheAccess.settings.read],
  }).output(CacheRuntimeStatsSchema),

  // List cache entries (without values) - Read access. Backends without an
  // affordable enumeration path return `supported: false`.
  listEntries: proc({
    ai: {
      effect: "read",
      description:
        "List cache entries (keys and metadata, no values) when the backend supports enumeration; reports unsupported otherwise.",
    },
    operationType: "query",
    userType: "authenticated",
    access: [cacheAccess.settings.read],
  })
    .input(ListCacheEntriesInputSchema)
    .output(ListCacheEntriesResultSchema),
};

// Export contract type
export type CacheContract = typeof cacheContract;

// Export client definition for type-safe forPlugin usage
export const CacheApi = createClientDefinition(cacheContract, pluginMetadata);
