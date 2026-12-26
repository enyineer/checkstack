import { pluginMetadata } from "@checkstack/notification-common";
import { isRuleGranted } from "@checkstack/common";
import { createExtensionPoint } from "@checkstack/backend-api";

/**
 * Resource read-access for notifications (follows, deliveries, team channels).
 *
 * A notification about a resource (e.g. "incidents for system X") must only be
 * listed to, followed by, and delivered to principals who can READ that
 * resource. notification-backend is a PLATFORM plugin and knows nothing about
 * who may read a catalog system or an automation, so the plugin that OWNS a
 * notification target type CONTRIBUTES a resolver for it.
 *
 * The extension point and the two generic resolver factories live here, in
 * `@checkstack/notification-backend-api`, rather than in notification-backend:
 * several owners (automation, gitops, script-packages) sit BELOW
 * notification-backend in the dependency graph and could not import it without
 * a cycle, and a contributor must not pull in the whole notification plugin.
 *
 * Targets with no registered resolver are judged by their governed parents
 * (an incident by its systems). For PEOPLE a target with no governed type at
 * all stays readable. For TEAMS (team channels) it fails closed: a team never
 * receives a notification nothing vouches for.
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
  NotificationUserReadPrincipal | NotificationTeamReadPrincipal;

/**
 * The key of a principal in a resolver's result map: the user id for people,
 * `team:<teamId>` for teams (so the two can never collide).
 */
export function principalKey(principal: NotificationReadPrincipal): string {
  return principal.kind === "team"
    ? `team:${principal.teamId}`
    : principal.userId;
}

export interface NotificationResourceAccessResolver {
  /**
   * The notification target type ids this resolver governs. Each MUST belong to
   * the registering plugin (`<pluginId>.<localId>`); the registry rejects a
   * target type outside the contributor's namespace when the resolver is
   * registered.
   */
  targetTypeIds: readonly string[];
  /**
   * The principal kinds this resolver understands. Default: every kind the
   * platform has today (`user` and `team`). The platform only ever hands
   * `filterReadable` principals of a kind listed here; a principal of any other
   * kind (one added to the platform later) is treated as able to read NOTHING,
   * so a new kind can never break, or be wrongly granted by, a resolver written
   * before it existed. Declare a kind only when you answer it correctly.
   */
  principalKinds?: readonly NotificationReadPrincipal["kind"][];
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

/** The principal kinds a resolver answers when it declares none. */
export const DEFAULT_READ_PRINCIPAL_KINDS: readonly NotificationReadPrincipal["kind"][] =
  ["user", "team"];

/**
 * Ask a resolver who may read `resourceKeys`, passing it only the principals
 * of a kind it declares. A principal of an undeclared kind is left out of the
 * result, which the platform reads as "can read none" (fail closed).
 */
export async function filterReadableByResolver({
  resolver,
  targetTypeId,
  principals,
  resourceKeys,
}: {
  resolver: NotificationResourceAccessResolver;
  targetTypeId: string;
  principals: readonly NotificationReadPrincipal[];
  resourceKeys: readonly string[];
}): Promise<Map<string, Set<string>>> {
  const kinds = resolver.principalKinds ?? DEFAULT_READ_PRINCIPAL_KINDS;
  const supported = principals.filter((principal) =>
    kinds.includes(principal.kind),
  );
  if (supported.length === 0) return new Map();
  return resolver.filterReadable({
    targetTypeId,
    principals: supported,
    resourceKeys,
  });
}

export interface NotificationResourceAccessExtensionPoint {
  register(resolver: NotificationResourceAccessResolver): void;
}

/**
 * Register a resolver that decides who may receive or follow notifications
 * about a plugin's resource type. Owned by notification-backend.
 */
export const notificationResourceAccessExtensionPoint =
  createExtensionPoint<NotificationResourceAccessExtensionPoint>({
    plugin: pluginMetadata,
    id: "resourceAccess",
    contributions: { register: "call" },
    description: "Register a resolver that decides who may receive or follow notifications about a plugin's resource type.",
    since: "1.0.0",
  });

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

/** Split people by whether their global rules are already known. */
function partitionPrincipals(
  principals: readonly NotificationReadPrincipal[],
): {
  known: NotificationUserReadPrincipal[];
  unknownUserIds: string[];
  teamIds: string[];
} {
  const known: NotificationUserReadPrincipal[] = [];
  const unknownUserIds: string[] = [];
  const teamIds: string[] = [];
  for (const principal of principals) {
    if (principal.kind === "team") teamIds.push(principal.teamId);
    else if (principal.accessRules === undefined)
      unknownUserIds.push(principal.userId);
    else known.push(principal);
  }
  return { known, unknownUserIds, teamIds };
}

/** The user ids holding `readRule` globally (a higher level counts). */
async function globalRuleHolders({
  principals,
  readRuleId,
  authClient,
}: {
  principals: readonly NotificationReadPrincipal[];
  readRuleId: string;
  authClient: Pick<RuleGatedAuthClient, "filterUsersByAccessRule">;
}): Promise<Set<string>> {
  const { known, unknownUserIds } = partitionPrincipals(principals);
  const holders = new Set<string>();
  for (const principal of known) {
    if (
      isRuleGranted({ granted: principal.accessRules ?? [], rule: readRuleId })
    ) {
      holders.add(principal.userId);
    }
  }
  if (unknownUserIds.length > 0) {
    for (const userId of await authClient.filterUsersByAccessRule({
      userIds: unknownUserIds,
      accessRule: readRuleId,
    })) {
      holders.add(userId);
    }
  }
  return holders;
}

/**
 * A resolver for targets gated by a RULE only (no per-object grants: the SLO
 * weekly digest, satellites, queues, GitOps providers). A person reads every
 * resource of the target when they hold `readRule` (a higher level of it
 * counts); a team reads them while at least one current manager of the team
 * holds it.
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
      const readers = await globalRuleHolders({
        principals,
        readRuleId: readRule.qualifiedId,
        authClient,
      });
      const { teamIds } = partitionPrincipals(principals);
      if (teamIds.length > 0) {
        const { teamIds: vouched } =
          await authClient.filterTeamsVouchedByManagers({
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

/** The auth S2S procedures a resource-gated resolver needs (a trusted service client). */
export interface ResourceGatedAuthClient {
  filterUsersByAccessRule(input: {
    userIds: string[];
    accessRule: string;
  }): Promise<string[]>;
  listAccessibleObjectIds(input: {
    userId: string;
    userType: "user" | "application";
    objectType: string;
    objectIds: string[];
    action: "read";
    hasGlobalAccess: boolean;
  }): Promise<string[]>;
  filterTeamReadable(input: {
    teamId: string;
    objectType: string;
    objectIds: string[];
    readRule?: string;
  }): Promise<{ readableIds: string[] }>;
}

/** Max `objectIds` auth accepts per `listAccessibleObjectIds` / `filterTeamReadable` call. */
export const NOTIFICATION_ACCESS_IDS_PER_CALL = 500;

function chunk(ids: readonly string[]): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += NOTIFICATION_ACCESS_IDS_PER_CALL) {
    chunks.push(ids.slice(i, i + NOTIFICATION_ACCESS_IDS_PER_CALL));
  }
  return chunks;
}

/**
 * A resolver for targets whose resources are TEAM-SCOPED (automations,
 * telemetry sources): the same decision the owner's own read endpoints use.
 * A person reads a resource when they hold the global `readRule` (a higher
 * level counts) or a team/instance grant on it (`listAccessibleObjectIds`); a
 * team reads the resources it holds a grant on, inherits through a linked
 * system, or that are public (`filterTeamReadable`). The resource key of the
 * target must be the resource id the grants are keyed on.
 */
export function createResourceGatedAccessResolver({
  targetTypeIds,
  objectType,
  readRule,
  authClient,
}: {
  targetTypeIds: readonly string[];
  /** The branded resource type the grants are keyed on (`fooResource.type`). */
  objectType: string;
  readRule: { qualifiedId: string };
  authClient: ResourceGatedAuthClient;
}): NotificationResourceAccessResolver {
  return {
    targetTypeIds,
    async filterReadable({ targetTypeId, principals, resourceKeys }) {
      const result = new Map<string, Set<string>>();
      if (!targetTypeIds.includes(targetTypeId) || resourceKeys.length === 0) {
        return result;
      }
      const chunks = chunk(resourceKeys);
      const globalHolders = await globalRuleHolders({
        principals,
        readRuleId: readRule.qualifiedId,
        authClient,
      });
      await Promise.all(
        principals.map(async (principal) => {
          const readable = new Set<string>();
          if (principal.kind === "team") {
            const perChunk = await Promise.all(
              chunks.map((objectIds) =>
                authClient.filterTeamReadable({
                  teamId: principal.teamId,
                  objectType,
                  objectIds,
                  readRule: readRule.qualifiedId,
                }),
              ),
            );
            for (const { readableIds } of perChunk) {
              for (const id of readableIds) readable.add(id);
            }
          } else {
            const perChunk = await Promise.all(
              chunks.map((objectIds) =>
                authClient.listAccessibleObjectIds({
                  userId: principal.userId,
                  userType: principal.userType,
                  objectType,
                  objectIds,
                  action: "read",
                  hasGlobalAccess: globalHolders.has(principal.userId),
                }),
              ),
            );
            for (const ids of perChunk) for (const id of ids) readable.add(id);
          }
          result.set(principalKey(principal), readable);
        }),
      );
      return result;
    },
  };
}
