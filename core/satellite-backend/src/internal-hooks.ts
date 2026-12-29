import { pluginMetadata } from "@checkstack/satellite-common";
import { defineHook } from "@checkstack/common";
import { z } from "zod";

/**
 * INTERNAL cluster hooks of the satellite plugin. They carry coordination
 * between this plugin's own pods (every pod receives a broadcast and the one
 * holding the satellite's socket acts), so they are an implementation detail:
 * nothing outside `satellite-backend` may subscribe to or emit them, and the
 * package entry point never re-exports this module (guarded by
 * `internal-hooks.test.ts`). The public, cross-plugin hooks live in
 * `./hooks.ts`.
 */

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
  plugin: pluginMetadata,
  id: "capability-config.changed",
  legacyIds: ["satellite.capabilityConfigChanged"],
  version: 1,
  description: "A capability's config changed; pods push it to connected satellites.",
  internal: true,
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
  plugin: pluginMetadata,
  id: "test-run.requested",
  legacyIds: ["satellite.testRunRequested"],
  version: 1,
  description: "A pod asked for an ad-hoc test run on a satellite.",
  internal: true,
  payload: z.object({
    correlationId: z.string(),
    satelliteId: z.string(),
  }),
  bestEffort: true,
});

const satelliteAccessRevokedSchema = z.object({
  satelliteId: z.string(),
  reason: z.enum(["token-replaced", "deleted"]),
});
export type SatelliteAccessRevoked = z.infer<
  typeof satelliteAccessRevokedSchema
>;

/**
 * Fired when a satellite's token stopped counting: it was replaced, or the
 * satellite was deleted. Every pod receives it (broadcast) and closes the
 * satellite's open sockets, all of them. A pod that misses it notices at the
 * next look at the token: before every secret, and at least every 15 seconds.
 */
export const satelliteAccessRevokedHook = defineHook({
  plugin: pluginMetadata,
  id: "access.revoked",
  version: 1,
  description: "A satellite's token stopped counting; pods close its connections.",
  internal: true,
  payload: satelliteAccessRevokedSchema,
  bestEffort: true,
});
