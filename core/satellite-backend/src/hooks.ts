import { defineHook } from "@checkstack/backend-api";
import { z } from "zod";

/**
 * Satellite hooks for cross-plugin communication.
 *
 * The connection-lifecycle hooks (`satellite.connected` / `.disconnected` /
 * `.heartbeat_lost`) were removed in Phase 4 (reactive automation engine
 * §10.6): satellite connection state is now the reactive
 * `satellite-connection` entity (see `./entity.ts`), and the equivalent
 * trigger events are derived from its changes.
 *
 * `satellite.removed` stays — it is a deletion/cleanup signal (consumed by
 * healthcheck-backend to scrub the satellite's id), not entity state.
 */
export const satelliteHooks = {
  /**
   * Emitted when a satellite is deleted.
   * Healthcheck-backend subscribes to scrub this satellite's ID
   * from all systemHealthChecks.satelliteIds arrays.
   */
  satelliteRemoved: defineHook({
    id: "satellite.removed",
    payload: z.object({ satelliteId: z.string() }),
  }),
} as const;

/**
 * Fired (via `notifyCapabilityConfigChanged`) when a domain plugin's capability
 * configuration for a satellite changes (e.g. a scrape-target CRUD mutation).
 *
 * satellite-backend subscribes in `broadcast` mode so EVERY pod receives it and
 * re-pushes `capability_config` to its OWN connected satellites - mirroring the
 * script-packages / sandbox-policy relays. Best-effort liveness; the config is
 * rebuilt fresh from the domain plugin's durable tables on the next connect
 * regardless, so a missed event self-heals.
 */
export const satelliteCapabilityConfigChangedHook = defineHook({
  id: "satellite.capabilityConfigChanged",
  payload: z.object({
    kind: z.string(),
    satelliteId: z.string().optional(),
  }),
  bestEffort: true,
});

/**
 * Fired when a pod wants an ad-hoc test run delivered to a satellite. Carries
 * ONLY the correlation id and the satellite id: the message itself waits in
 * the shared cache (see `test-run-router.ts`). Every pod receives it
 * (broadcast); the one holding the satellite's socket delivers it.
 */
export const satelliteTestRunRequestedHook = defineHook({
  id: "satellite.testRunRequested",
  payload: z.object({
    correlationId: z.string(),
    satelliteId: z.string(),
  }),
  bestEffort: true,
});
