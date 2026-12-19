import { type NotificationReadPrincipal, type NotificationResourceAccessExtensionPoint, type NotificationResourceAccessResolver } from "@checkstack/notification-backend-api";
import { createOwnedRegistry, type AuthUser, type ExtensionPointFactory } from "@checkstack/backend-api";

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
 * Targets with no registered resolver are judged by their governed parents
 * (an incident by its systems). For PEOPLE a target with no governed type at
 * all keeps the previous behavior (readable). For TEAMS (team channels) it
 * fails closed: a team never receives a notification nothing vouches for.
 *
 * Dependency direction: the contributor imports notification-backend;
 * notification-backend imports no domain plugin.
 */

export interface NotificationResourceAccessRegistry {
  extensionPoint: ExtensionPointFactory<NotificationResourceAccessExtensionPoint>;
  /** The resolver governing a target type, if any. */
  get(targetTypeId: string): NotificationResourceAccessResolver | undefined;
}

/**
 * In-process registry (code registered at boot on every pod - not state). Built
 * on `createOwnedRegistry` keyed by target type id (`"verify"`: a plugin may only
 * govern its own target types): a second resolver for a target throws naming both
 * plugins, and an uninstalled plugin's resolvers are removed.
 */
export function createNotificationResourceAccessRegistry(): NotificationResourceAccessRegistry {
  const byTarget = createOwnedRegistry<{
    targetTypeId: string;
    resolver: NotificationResourceAccessResolver;
  }>({
    name: "notification.resource-access",
    idMode: "verify",
    idOf: (entry) => entry.targetTypeId,
  });
  return {
    extensionPoint: ({ plugin }) => ({
      register: (resolver) => {
        for (const targetTypeId of resolver.targetTypeIds) {
          byTarget.register({
            owner: plugin,
            definition: { targetTypeId, resolver },
          });
        }
      },
    }),
    get: (targetTypeId) => byTarget.get(targetTypeId)?.resolver,
  };
}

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
    kind: "user",
    userId: user.id,
    userType: user.type,
    accessRules: user.accessRules ?? [],
  };
}


