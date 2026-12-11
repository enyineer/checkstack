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
