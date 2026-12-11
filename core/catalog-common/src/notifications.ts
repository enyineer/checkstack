import {
  createSubjectKindBuilder,
  defineNotificationTarget,
} from "@checkstack/notification-common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Builders for the catalog plugin's notification subject kinds. Use these
 * instead of constructing `NotificationSubject` literals so the kind
 * namespace stays in sync with the plugin id.
 */
export const createSystemSubject = createSubjectKindBuilder(
  pluginMetadata,
  "system",
);

export const createGroupSubject = createSubjectKindBuilder(
  pluginMetadata,
  "group",
);

// ─── Notification targets ────────────────────────────────────────────────────
// Catalog owns the platform's "system" and "group" target types. Emitting
// plugins (anomaly, incident, maintenance, healthcheck, ...) reference
// these objects directly in their alert types' `about` lists - no strings,
// no per-plugin lifecycle code.

export interface CatalogSystemResource {
  systemId: string;
  systemName: string;
}

export interface CatalogGroupResource {
  groupId: string;
  groupName: string;
}

/**
 * The "system" target type. Resources are the entries of catalog's
 * `systems` table; the catalog backend pushes them to notification-
 * backend whenever a system is created, renamed, or deleted, and
 * declares each system's parent catalog groups, so a follow on a group
 * covers every system in it.
 */
export const catalogSystemTarget = defineNotificationTarget({
  pluginMetadata,
  localId: "system",
  resourceKind: "system",
  keyOf: ({ systemId }: CatalogSystemResource) => systemId,
  labelOf: ({ systemName }) => systemName,
  parents: { targetTypeId: `${pluginMetadata.pluginId}.group` },

});

/**
 * The "group" target type. Catalog groups have no parent resources; a group
 * hangs directly under "everything", and following it covers its systems
 * (and, through them, their incidents, checks, ...).
 */
export const catalogGroupTarget = defineNotificationTarget({
  pluginMetadata,
  localId: "group",
  resourceKind: "group",
  keyOf: ({ groupId }: CatalogGroupResource) => groupId,
  labelOf: ({ groupName }) => groupName,

});
