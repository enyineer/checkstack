import { z } from "zod";
import { createSignal } from "@checkstack/signal-common";
import { catalogAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Broadcast whenever a catalog entity (system, group, environment, or a
 * system's memberships) is created, updated, or deleted - by ANY path: the UI,
 * the AI assistant (which mutates on the backend, so no frontend mutation
 * runs), GitOps reconcile, or another pod/user. The frontend signal
 * auto-invalidator refreshes every client's `[[catalog]]` react-query cache
 * from it, so an open catalog/system page never serves a stale list after an
 * out-of-band change.
 *
 * Catalog reads are coarse (one `listSystems` list backs the catalog page AND
 * the system detail page, which resolves a system by finding it in that list),
 * so a single coarse "changed" signal is the right granularity: the
 * auto-invalidator keys off `pluginId`, not the payload. The payload is
 * descriptive only (debugging / future targeted consumers).
 */
export const CATALOG_CHANGED = createSignal({
  plugin: pluginMetadata,
  // Anonymous sockets get it only when the Anonymous role holds this rule.
  accessRule: catalogAccess.system.read,
  id: "changed",
  scope: "plugin",
  payloadSchema: z.object({
    /** Which kind of catalog entity changed. */
    entity: z.enum(["system", "group", "environment", "membership"]),
    /** What happened to it. */
    action: z.enum(["created", "updated", "deleted"]),
    /** The affected entity id, when applicable. */
    id: z.string().optional(),
  }),
});

/**
 * Broadcast when something on ONE system's hub changed: its health status, an
 * incident or maintenance linked to it, a dependency edge, ... Emitted by
 * catalog-backend from the change hooks the hub contributors declare, and by
 * a domain backend directly where it has no hook (health status changes).
 *
 * Keyed to the catalog plugin, so the frontend auto-invalidator refreshes
 * `getSystemSituation` / `getSystemActivity` without catalog-frontend listing
 * any foreign signal. `systemId` is the resource key for targeted consumers.
 */
export const SYSTEM_SITUATION_CHANGED = createSignal({
  plugin: pluginMetadata,
  // Anonymous sockets get it only when the Anonymous role holds this rule.
  accessRule: catalogAccess.system.read,
  id: "system.situation_changed",
  scope: "plugin",
  payloadSchema: z.object({
    systemId: z.string(),
    /** Source that changed, e.g. `"healthcheck"` or `"incident"`. */
    sourceId: z.string().optional(),
  }),
});
