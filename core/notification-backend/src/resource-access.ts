import { createExtensionPoint, type AuthUser } from "@checkstack/backend-api";
import type { ExtensionPointFactory } from "@checkstack/backend-api";

/**
 * Resource read-access for notification groups.
 *
 * A notification group that is tied to a resource (e.g. "incidents for system
 * X") must only be listed to, subscribed by, and delivered to users who can
 * READ that resource. notification-backend is a PLATFORM plugin and knows
 * nothing about who may read a catalog system, so it DEFINES this extension
 * point and the plugin that OWNS a notification target type (catalog for
 * `catalog.system` / `catalog.group`) CONTRIBUTES a resolver for it.
 *
 * Targets with no registered resolver keep the previous behavior (everyone
 * authenticated may see / subscribe / receive), so plugins that never opted in
 * are unaffected.
 *
 * Dependency direction: the contributor imports notification-backend;
 * notification-backend imports no domain plugin.
 */

/** A principal whose read access is being evaluated. */
export interface NotificationReadPrincipal {
  userId: string;
  userType: "user" | "application";
  /**
   * The principal's GLOBAL access rules when already known (request path:
   * taken from the authenticated principal). Undefined at dispatch fan-out,
   * where only the subscriber's user id is known; the resolver then looks the
   * rules up itself.
   */
  accessRules?: readonly string[];
}

export interface NotificationResourceAccessResolver {
  /**
   * The notification target type ids this resolver governs. Each MUST belong to
   * the registering plugin (`<pluginId>.<localId>`).
   */
  targetTypeIds: readonly string[];
  /**
   * For each principal, the subset of `resourceKeys` (resources of
   * `targetTypeId`) it may READ. A principal missing from the result is
   * treated as able to read none of them.
   */
  filterReadable(args: {
    targetTypeId: string;
    principals: readonly NotificationReadPrincipal[];
    resourceKeys: readonly string[];
  }): Promise<Map<string, Set<string>>>;
}

export interface NotificationResourceAccessExtensionPoint {
  register(
    resolver: NotificationResourceAccessResolver,
  ): void;
}

export interface NotificationResourceAccessRegistry {
  extensionPoint: ExtensionPointFactory<NotificationResourceAccessExtensionPoint>;
  /** The resolver governing a target type, if any. */
  get(targetTypeId: string): NotificationResourceAccessResolver | undefined;
}

/** In-process registry (code registered at boot on every pod - not state). */
export function createNotificationResourceAccessRegistry(): NotificationResourceAccessRegistry {
  const byTarget = new Map<string, NotificationResourceAccessResolver>();
  return {
    extensionPoint: ({ plugin }) => ({
      register: (resolver) => {
        for (const targetTypeId of resolver.targetTypeIds) {
          if (!targetTypeId.startsWith(`${plugin.pluginId}.`)) {
            throw new Error(
              `Plugin ${plugin.pluginId} cannot register a notification access resolver for target ${targetTypeId} (not its own target type)`,
            );
          }
          if (byTarget.has(targetTypeId)) {
            throw new Error(
              `A notification access resolver for target ${targetTypeId} is already registered`,
            );
          }
          byTarget.set(targetTypeId, resolver);
        }
      },
    }),
    get: (targetTypeId) => byTarget.get(targetTypeId),
  };
}

/**
 * Register a resolver that decides who may receive or subscribe to
 * notifications about a plugin's resource type.
 */
export const notificationResourceAccessExtensionPoint =
  createExtensionPoint<NotificationResourceAccessExtensionPoint>(
    "notification.resourceAccess",
  );

/**
 * The read principal for a request caller, or `undefined` for a trusted
 * service (services are not filtered). Anonymous callers never reach the
 * authenticated endpoints this is used on.
 */
export function readPrincipalOf(
  user: AuthUser | undefined,
): NotificationReadPrincipal | "service" | undefined {
  if (!user) return undefined;
  if (user.type === "service") return "service";
  return {
    userId: user.id,
    userType: user.type,
    accessRules: user.accessRules ?? [],
  };
}

/** A notification group's owning resource. */
export interface GroupResource {
  targetTypeId: string;
  resourceKey: string;
}

/** The spec / target facts needed to map a group id back to its resource. */
export interface GroupResourceIndex {
  specs: ReadonlyArray<{
    ownerPlugin: string;
    localId: string;
    targetTypeId: string;
  }>;
  targets: ReadonlyArray<{
    targetTypeId: string;
    legacyGroupIdTemplate: string | null;
  }>;
}

/**
 * Map a notification group id to the resource(s) it belongs to. Spec groups
 * are named `<ownerPlugin>.<localId>.<resourceKey>`; legacy groups follow their
 * target's `legacyGroupIdTemplate` (e.g. `catalog.system.{resourceKey}`). A
 * group matching nothing (a free-form plugin group) has no owning resource and
 * returns an empty list.
 */
export function resourcesOfGroup({
  groupId,
  index,
}: {
  groupId: string;
  index: GroupResourceIndex;
}): GroupResource[] {
  const out = new Map<string, GroupResource>();
  const add = (targetTypeId: string, resourceKey: string) => {
    if (resourceKey.length === 0) return;
    out.set(`${targetTypeId}\n${resourceKey}`, { targetTypeId, resourceKey });
  };
  for (const spec of index.specs) {
    const prefix = `${spec.ownerPlugin}.${spec.localId}.`;
    if (groupId.startsWith(prefix)) {
      add(spec.targetTypeId, groupId.slice(prefix.length));
    }
  }
  for (const target of index.targets) {
    const template = target.legacyGroupIdTemplate;
    if (!template) continue;
    const at = template.indexOf("{resourceKey}");
    if (at === -1) continue;
    const prefix = template.slice(0, at);
    const suffix = template.slice(at + "{resourceKey}".length);
    if (
      groupId.length > prefix.length + suffix.length &&
      groupId.startsWith(prefix) &&
      groupId.endsWith(suffix)
    ) {
      add(
        target.targetTypeId,
        groupId.slice(prefix.length, groupId.length - suffix.length),
      );
    }
  }
  return [...out.values()];
}

/**
 * Run a resolver, failing CLOSED: a resolver error means "readable: nothing"
 * (the same fail-closed stance as the RPC middleware's S2S access checks).
 */
async function safeFilterReadable({
  resolver,
  targetTypeId,
  principals,
  resourceKeys,
  onError,
}: {
  resolver: NotificationResourceAccessResolver;
  targetTypeId: string;
  principals: readonly NotificationReadPrincipal[];
  resourceKeys: readonly string[];
  onError?: (error: unknown) => void;
}): Promise<Map<string, Set<string>>> {
  if (principals.length === 0 || resourceKeys.length === 0) return new Map();
  try {
    return await resolver.filterReadable({
      targetTypeId,
      principals,
      resourceKeys,
    });
  } catch (error) {
    onError?.(error);
    return new Map();
  }
}

/**
 * Which of `groupIds` the principal may see / subscribe to. A group is allowed
 * when every resource it belongs to is either ungoverned (no resolver for its
 * target) or readable by the principal. Groups with no owning resource are
 * always allowed (previous behavior).
 */
export async function filterVisibleGroupIds({
  principal,
  groupIds,
  index,
  getResolver,
  onError,
}: {
  principal: NotificationReadPrincipal;
  groupIds: readonly string[];
  index: GroupResourceIndex;
  getResolver: (
    targetTypeId: string,
  ) => NotificationResourceAccessResolver | undefined;
  onError?: (error: unknown) => void;
}): Promise<Set<string>> {
  const resourcesByGroup = new Map<string, GroupResource[]>();
  const keysByTarget = new Map<string, Set<string>>();
  for (const groupId of groupIds) {
    const governed = resourcesOfGroup({ groupId, index }).filter((r) =>
      getResolver(r.targetTypeId),
    );
    resourcesByGroup.set(groupId, governed);
    for (const r of governed) {
      const keys = keysByTarget.get(r.targetTypeId) ?? new Set<string>();
      keys.add(r.resourceKey);
      keysByTarget.set(r.targetTypeId, keys);
    }
  }

  const readableByTarget = new Map<string, Set<string>>();
  for (const [targetTypeId, keys] of keysByTarget) {
    const resolver = getResolver(targetTypeId);
    if (!resolver) continue;
    const result = await safeFilterReadable({
      resolver,
      targetTypeId,
      principals: [principal],
      resourceKeys: [...keys],
      onError,
    });
    readableByTarget.set(
      targetTypeId,
      result.get(principal.userId) ?? new Set<string>(),
    );
  }

  const visible = new Set<string>();
  for (const groupId of groupIds) {
    const governed = resourcesByGroup.get(groupId) ?? [];
    if (
      governed.every((r) =>
        readableByTarget.get(r.targetTypeId)?.has(r.resourceKey),
      )
    ) {
      visible.add(groupId);
    }
  }
  return visible;
}

/**
 * Dispatch fan-out filter: keep only recipients who can READ at least one of
 * the dispatched resources they are subscribed through. `viaResourceKeys` maps
 * each candidate recipient to the resource keys (of `targetTypeId`) whose
 * group(s) they subscribe to. With no resolver for the target, every candidate
 * is kept (previous behavior).
 */
export async function filterRecipientsByReadAccess({
  targetTypeId,
  viaResourceKeys,
  resolver,
  onError,
}: {
  targetTypeId: string;
  viaResourceKeys: ReadonlyMap<string, ReadonlySet<string>>;
  resolver: NotificationResourceAccessResolver | undefined;
  onError?: (error: unknown) => void;
}): Promise<string[]> {
  const candidates = [...viaResourceKeys.keys()];
  if (!resolver) return candidates;
  const allKeys = new Set<string>();
  for (const keys of viaResourceKeys.values()) {
    for (const k of keys) allKeys.add(k);
  }
  const readable = await safeFilterReadable({
    resolver,
    targetTypeId,
    principals: candidates.map((userId) => ({ userId, userType: "user" })),
    resourceKeys: [...allKeys],
    onError,
  });
  return candidates.filter((userId) => {
    const canRead = readable.get(userId);
    if (!canRead) return false;
    for (const k of viaResourceKeys.get(userId) ?? []) {
      if (canRead.has(k)) return true;
    }
    return false;
  });
}
