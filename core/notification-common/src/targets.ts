/**
 * Notification target types: the kinds of resource people can FOLLOW
 * (a catalog system, a catalog group, an incident, a satellite, ...).
 *
 * A target type is owned by exactly one plugin. The owner:
 *   1. Defines + exports the target object via `defineNotificationTarget`,
 *      declaring its type-level parent (an incident's parent is a system).
 *   2. Registers it on `notificationFollowExtensionPoint` (backend).
 *   3. Optionally tells notification-backend about its resources
 *      (`upsertNotificationResource` / `removeNotificationResource`) so follow
 *      lists show their names, and about durable parent edges
 *      (`setNotificationResourceParents`, e.g. system -> group). Short-lived
 *      resources (incidents) can instead pass their parents with each
 *      notification and each Follow button.
 *
 * See `follows.ts` for alert types and the follow decision.
 */

interface PluginMetadataLike {
  pluginId: string;
}

/**
 * Declarative parent reference. The target owner declares what type
 * its parent resources have ("catalogSystemTarget's parents are
 * catalogGroupTarget"); the actual parent edges live in
 * notification-backend's `notification_resource_parents` table and are
 * kept in sync by the target owner via `setNotificationResourceParents`
 * (called whenever a child's parent set changes — e.g. addSystemToGroup
 * in catalog).
 *
 * No callback at dispatch time — notification-backend reads the edges
 * from its own DB. Keeps dispatch fully server-local.
 */
export interface NotificationTargetParents {
  targetTypeId: string;
}

/**
 * The on-disk representation of a known resource. Plugins owning a
 * target type push these to notification-backend; the backend persists
 * them so the audit/settings UI can render display labels and dispatch
 * can iterate resources without round-tripping the owner.
 */
export interface NotificationTargetResourceRecord {
  /** Stable id within the target type. */
  resourceKey: string;
  /** Human-friendly label shown in subscription UIs. */
  displayLabel: string;
}

/**
 * The full shape of a notification target. Plugins consume this via
 * named imports and reference it from their subscription specs — never
 * by string id.
 */
export interface NotificationTarget<TResource, TId extends string = string> {
  /**
   * `<ownerPluginId>.<localId>` — namespacing prevents collisions. Typed by
   * its local id, so two targets are distinct types even with the same
   * resource shape (an alert type's `about()` rejects a target it is not
   * about at compile time).
   */
  readonly targetTypeId: TId;
  readonly ownerPlugin: string;
  readonly localId: string;
  readonly resourceKind: string;
  /** Pulls the stable key out of a resource shape — used everywhere. */
  keyOf(resource: TResource): string;
  /**
   * Pulls a human-friendly label out of a resource shape — used for
   * upsertNotificationResource calls and the settings audit page.
   */
  labelOf(resource: TResource): string;
  /** Optional parent target. Edges populated via setNotificationResourceParents. */
  readonly parents?: NotificationTargetParents;
  /**
   * The page that shows one resource, so the Following list can link to it:
   * `linkOf: (systemId) => resolveRoute(catalogRoutes.routes.systemDetail, { systemId })`.
   * Use the key only as a path segment or query value.
   */
  readonly linkOf?: (resourceKey: string) => string;
}

/**
 * Plugin-bound input to `defineNotificationTarget`. The plugin author
 * supplies a *local* id; the factory namespaces it with the plugin's
 * id, mirroring `createAlertTypeFactory` and the existing
 * `createCollapseKeyBuilder` pattern.
 */
export interface NotificationTargetInput<TResource, TLocal extends string = string> {
  pluginMetadata: PluginMetadataLike;
  localId: TLocal;
  resourceKind: string;
  keyOf: NotificationTarget<TResource>["keyOf"];
  labelOf: NotificationTarget<TResource>["labelOf"];
  parents?: NotificationTargetParents;
  linkOf?: (resourceKey: string) => string;
}

/**
 * Infers the resource shape from `keyOf`'s parameter and keeps the local id
 * as a literal, so annotate `keyOf` (`keyOf: (s: SystemResource) => s.id`)
 * instead of passing type arguments.
 */
export function defineNotificationTarget<TResource, const TLocal extends string>(
  input: NotificationTargetInput<TResource, TLocal>,
): NotificationTarget<TResource, `${string}.${TLocal}`> {
  if (input.localId.includes(".")) {
    throw new Error(
      `Notification target localId must not contain '.', got ${JSON.stringify(input.localId)}`,
    );
  }
  const targetTypeId: `${string}.${TLocal}` = `${input.pluginMetadata.pluginId}.${input.localId}`;
  return {
    targetTypeId,
    ownerPlugin: input.pluginMetadata.pluginId,
    localId: input.localId,
    resourceKind: input.resourceKind,
    keyOf: input.keyOf,
    labelOf: input.labelOf,
    parents: input.parents,
    linkOf: input.linkOf,
  };
}

/**
 * Wire-format used when a target owner registers its target type with
 * notification-backend on startup. Excludes the live functions
 * (`keyOf` / `labelOf` / `parents.resolve`)
 * because those run in the owner's process — backend only stores
 * metadata.
 */
export interface RegisteredNotificationTargetRecord {
  targetTypeId: string;
  ownerPlugin: string;
  resourceKind: string;
  parentTargetTypeId?: string;
  /** `linkOf` as a path with `{resourceKey}` where the key goes. */
  linkTemplate?: string;
}

/** Stands in for the key while `linkOf` is turned into a template. */
const LINK_KEY_SENTINEL = "__checkstack_resource_key__";

/** Turn a target's `linkOf` into a stored template (`/systems/{resourceKey}`). */
export function linkTemplateOf(
  linkOf: ((resourceKey: string) => string) | undefined,
): string | undefined {
  if (!linkOf) return undefined;
  return linkOf(LINK_KEY_SENTINEL).replaceAll(LINK_KEY_SENTINEL, "{resourceKey}");
}

/** Fill a stored link template with one resource's key. */
export function fillLinkTemplate({
  template,
  resourceKey,
}: {
  template: string;
  resourceKey: string;
}): string {
  return template.replaceAll("{resourceKey}", encodeURIComponent(resourceKey));
}

export function targetToRegistration<TResource>(
  target: NotificationTarget<TResource>,
): RegisteredNotificationTargetRecord {
  return {
    targetTypeId: target.targetTypeId,
    ownerPlugin: target.ownerPlugin,
    resourceKind: target.resourceKind,
    parentTargetTypeId: target.parents?.targetTypeId,
    linkTemplate: linkTemplateOf(target.linkOf),
  };
}
