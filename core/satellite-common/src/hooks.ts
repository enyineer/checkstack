import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { defineHook } from "@checkstack/common";

/**
 * Satellite hooks for cross-plugin communication.
 *
 * Connection state is the reactive `satellite-connection` entity; this hook is
 * a deletion/cleanup signal, not entity state.
 */
export const satelliteHooks = {
  /**
   * Emitted when a satellite is deleted. Healthcheck-backend subscribes to
   * scrub this satellite's ID from all systemHealthChecks.satelliteIds arrays.
   */
  satelliteRemoved: defineHook({
    plugin: pluginMetadata,
    id: "satellite.removed",
    legacyIds: ["satellite.removed"],
    version: 1,
    description: "A satellite was removed.",
    // Recorded in the transaction that deletes it.
    outbox: true,
    payload: z.object({ satelliteId: z.string() }),
  }),
} as const;
