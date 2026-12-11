import type {
  AuthUser,
  ExtensionPointFactory,
  NotificationReadPrincipal,
  NotificationResourceAccessExtensionPoint,
  NotificationResourceAccessResolver,
} from "@checkstack/backend-api";

// The extension point, principal types and generic resolvers live in
// @checkstack/backend-api (owners below notification-backend register too).
export {
  notificationResourceAccessExtensionPoint,
  principalKey,
  createRuleGatedAccessResolver,
  createResourceGatedAccessResolver,
} from "@checkstack/backend-api";
export type {
  NotificationReadPrincipal,
  NotificationUserReadPrincipal,
  NotificationTeamReadPrincipal,
  NotificationResourceAccessResolver,
  NotificationResourceAccessExtensionPoint,
  RuleGatedAuthClient,
  ResourceGatedAuthClient,
} from "@checkstack/backend-api";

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


