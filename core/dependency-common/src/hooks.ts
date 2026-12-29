import { pluginMetadata } from "./plugin-metadata";
import { defineHook } from "@checkstack/common";
import { z } from "zod";
import { DerivedStateSchema } from "./schemas";

/**
 * Dependency hooks other plugins can subscribe to.
 *
 * The dependency edge lifecycle itself is announced by the generic
 * `core.resource.created|updated|deleted` hooks (resource type
 * `dependencyResourceTypes.dependency`); this module only holds the derived
 * fan-out signal below.
 */
export const dependencyHooks = {
  /**
   * Emitted when an upstream system's state change has propagated through the
   * dependency graph and produced derived-state changes on one or more
   * downstream systems. Carries the affected downstream systems with their
   * previous and new derived states so subscribers don't have to re-query the
   * graph.
   *
   * Fires only when at least one downstream state actually changed. Emitted
   * from `evaluateAndNotifyDownstream` once per upstream event.
   */
  impactPropagated: defineHook({
    plugin: pluginMetadata,
    id: "impact.propagated",
    legacyIds: ["dependency.impact_propagated"],
    version: 1,
    // Recorded in the transaction that stores the new states, so a listener
    // hears about every change that was committed.
    outbox: true,
    description:
      "An upstream system's state change moved the derived state of one or more downstream systems.",
    payload: z.object({
      sourceSystemId: z.string(),
      affectedSystems: z.array(
        z.object({
          systemId: z.string(),
          previousState: DerivedStateSchema.nullable(),
          newState: DerivedStateSchema.nullable(),
        }),
      ),
      timestamp: z.string(),
    }),
  }),
} as const;
