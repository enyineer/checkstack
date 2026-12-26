import { createSignal } from "@checkstack/signal-common";
import { dependencyAccess as dependencySignalAccess } from "./access";
import { z } from "zod";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Broadcast when dependency definitions change (created, updated, deleted).
 * Frontend components can refetch the dependency graph.
 */
export const DEPENDENCY_CHANGED = createSignal({
  plugin: pluginMetadata,
  // Anonymous sockets get it only when the Anonymous role holds this rule.
  accessRule: dependencySignalAccess.dependency.read,
  id: "changed",
  scope: "plugin",
  payloadSchema: z.object({
    dependencyId: z.string(),
    sourceSystemId: z.string(),
    targetSystemId: z.string(),
    action: z.enum(["created", "updated", "deleted"]),
  }),
});

/**
 * Broadcast when computed dependency warnings change for one or more systems.
 * Badge components listen to this to refresh without polling.
 */
export const DEPENDENCY_WARNINGS_CHANGED = createSignal({
  plugin: pluginMetadata,
  // Anonymous sockets get it only when the Anonymous role holds this rule.
  accessRule: dependencySignalAccess.dependency.read,
  id: "warnings.changed",
  scope: "plugin",
  payloadSchema: z.object({
    affectedSystemIds: z.array(z.string()),
  }),
});
