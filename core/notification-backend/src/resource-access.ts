import { createExtensionPoint, type AuthUser } from "@checkstack/backend-api";
import { isRuleGranted } from "@checkstack/common";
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
 * Targets with no registered resolver are judged by their governed parents
 * (an incident by its systems). For PEOPLE a target with no governed type at
 * all keeps the previous behavior (readable). For TEAMS (team channels) it
 * fails closed: a team never receives a notification nothing vouches for.
 *
 * Dependency direction: the contributor imports notification-backend;
 * notification-backend imports no domain plugin.
 */

/** A person (or application) whose read access is being evaluated. */
export interface NotificationUserReadPrincipal {
  kind: "user";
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

/**
 * A TEAM whose read access is being evaluated (team channels). Teams hold no
 * global rules: a resolver answers with `auth.filterTeamReadable` (the team's
 * grants, inherited links and public objects) and, for a rule leaf, with
 * `auth.filterTeamsVouchedByManagers` (a current manager holds the rule).
 */
export interface NotificationTeamReadPrincipal {
  kind: "team";
  teamId: string;
}

/** A principal whose read access is being evaluated. */
export type NotificationReadPrincipal =
  | NotificationUserReadPrincipal
  | NotificationTeamReadPrincipal;

/**
 * The key of a principal in a resolver's result map: the user id for people,
 * `team:<teamId>` for teams (so the two can never collide).
 */
export function principalKey(principal: NotificationReadPrincipal): string {
  return principal.kind === "team" ? `team:${principal.teamId}` : principal.userId;
}

export interface NotificationResourceAccessResolver {
  /**
   * The notification target type ids this resolver governs. Each MUST belong to
   * the registering plugin (`<pluginId>.<localId>`).
   */
  targetTypeIds: readonly string[];
  /**
   * For each principal, the subset of `resourceKeys` (resources of
   * `targetTypeId`) it may READ, keyed by {@link principalKey}. A principal
   * missing from the result is treated as able to read none of them. Team
   * principals MUST be answered as teams (never by a member's access).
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
    kind: "user",
    userId: user.id,
    userType: user.type,
    accessRules: user.accessRules ?? [],
  };
}


/** The auth S2S procedures a rule-gated resolver needs (a trusted service client). */
export interface RuleGatedAuthClient {
  filterUsersByAccessRule(input: {
    userIds: string[];
    accessRule: string;
  }): Promise<string[]>;
  filterTeamsVouchedByManagers(input: {
    teamIds: string[];
    accessRule: string;
  }): Promise<{ teamIds: string[] }>;
}

/**
 * A resolver for targets gated by a RULE only (no per-object grants: the SLO
 * weekly digest, satellites). A person reads every resource of the target
 * when they hold `readRule` (a higher level of it counts); a team reads them
 * while at least one current manager of the team holds it.
 */
export function createRuleGatedAccessResolver({
  targetTypeIds,
  readRule,
  authClient,
}: {
  targetTypeIds: readonly string[];
  readRule: { qualifiedId: string };
  authClient: RuleGatedAuthClient;
}): NotificationResourceAccessResolver {
  return {
    targetTypeIds,
    async filterReadable({ targetTypeId, principals, resourceKeys }) {
      const result = new Map<string, Set<string>>();
      if (!targetTypeIds.includes(targetTypeId) || resourceKeys.length === 0) {
        return result;
      }
      const readers = new Set<string>();
      const unknownUsers: string[] = [];
      const teamIds: string[] = [];
      for (const principal of principals) {
        if (principal.kind === "team") {
          teamIds.push(principal.teamId);
        } else if (principal.accessRules === undefined) {
          unknownUsers.push(principal.userId);
        } else if (
          isRuleGranted({ granted: principal.accessRules, rule: readRule.qualifiedId })
        ) {
          readers.add(principal.userId);
        }
      }
      if (unknownUsers.length > 0) {
        for (const userId of await authClient.filterUsersByAccessRule({
          userIds: unknownUsers,
          accessRule: readRule.qualifiedId,
        })) {
          readers.add(userId);
        }
      }
      if (teamIds.length > 0) {
        const { teamIds: vouched } = await authClient.filterTeamsVouchedByManagers({
          teamIds,
          accessRule: readRule.qualifiedId,
        });
        for (const teamId of vouched) {
          readers.add(principalKey({ kind: "team", teamId }));
        }
      }
      for (const principal of principals) {
        const key = principalKey(principal);
        if (readers.has(key)) result.set(key, new Set(resourceKeys));
      }
      return result;
    },
  };
}
