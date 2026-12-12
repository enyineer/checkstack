import type { InferClient } from "@checkstack/common";
import {
  isAccessRuleSatisfied,
} from "@checkstack/common";
import type { AuthApi } from "@checkstack/auth-common";
import {
  catalogAccess,
  catalogGroupTarget,
  catalogResourceTypes,
  catalogSystemTarget } from "@checkstack/catalog-common";
import {
  principalKey,
  type NotificationResourceAccessResolver,
  type NotificationUserReadPrincipal,
} from "@checkstack/notification-backend";

/** The auth S2S procedures the resolver needs (a trusted service client). */
export type CatalogNotificationAuthClient = Pick<
  InferClient<typeof AuthApi>,
  "filterUsersByAccessRule" | "listAccessibleObjectIds" | "filterTeamReadable"
>;

type CatalogReadRule =
  | typeof catalogAccess.system.read
  | typeof catalogAccess.group.read;

/** Max `objectIds` auth accepts per `listAccessibleObjectIds` call. */
export const AUTH_OBJECT_IDS_PER_CALL = 500;

/** Split `ids` into consecutive chunks of at most `size`. */
export function chunkIds({
  ids,
  size,
}: {
  ids: readonly string[];
  size: number;
}): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}

/** Per notification target: the catalog read rule + the ReBAC object type. */
function catalogTargetAccess(targetTypeId: string):
  | { readRule: CatalogReadRule; manageRuleId: string; objectType: string }
  | undefined {
  if (targetTypeId === catalogSystemTarget.targetTypeId) {
    return {
      readRule: catalogAccess.system.read,
      manageRuleId: catalogAccess.system.manage.qualifiedId,
      objectType: catalogResourceTypes.system,
    };
  }
  if (targetTypeId === catalogGroupTarget.targetTypeId) {
    return {
      readRule: catalogAccess.group.read,
      manageRuleId: catalogAccess.group.manage.qualifiedId,
      objectType: catalogResourceTypes.group,
    };
  }
  return undefined;
}

/**
 * Catalog's contribution to notification-backend's resource read-access
 * extension point: who may READ a catalog system / group, so the follows of
 * them are only listed to, settable by, and delivered to readers. Applies the SAME decision the catalog's own read endpoints use: the
 * global read rule (or manage, which implies read) as `hasGlobalAccess`, then
 * auth's team/instance grants (including private resources) via
 * `listAccessibleObjectIds`.
 *
 * At dispatch fan-out only the follower ids are known, so global-rule holders
 * are looked up in ONE batched `filterUsersByAccessRule` call per rule.
 *
 * A TEAM principal (a team channel) is answered as the team, never through a
 * member: `auth.filterTeamReadable` (the team's grants, inherited links and
 * public objects).
 */
export function createCatalogNotificationAccessResolver({
  authClient,
}: {
  authClient: CatalogNotificationAuthClient;
}): NotificationResourceAccessResolver {
  return {
    targetTypeIds: [
      catalogSystemTarget.targetTypeId,
      catalogGroupTarget.targetTypeId,
    ],
    async filterReadable({ targetTypeId, principals, resourceKeys }) {
      const result = new Map<string, Set<string>>();
      const access = catalogTargetAccess(targetTypeId);
      if (!access || principals.length === 0 || resourceKeys.length === 0) {
        return result;
      }

      const users = principals.filter(
        (p): p is NotificationUserReadPrincipal => p.kind === "user",
      );
      const teams = principals.flatMap((p) => (p.kind === "team" ? [p.teamId] : []));
      const globalHolders = await resolveGlobalReaders({
        principals: users,
        readRule: access.readRule,
        manageRuleId: access.manageRuleId,
        authClient,
      });

      // auth caps `objectIds` per call (AUTH_OBJECT_IDS_PER_CALL); a catalog
      // with more systems than that would otherwise be rejected as a whole and
      // fail closed to "nothing readable", hiding every group past the cap.
      const chunks = chunkIds({
        ids: resourceKeys,
        size: AUTH_OBJECT_IDS_PER_CALL,
      });
      await Promise.all(
        teams.map(async (teamId) => {
          const readable = new Set<string>();
          const perChunk = await Promise.all(
            chunks.map((objectIds) =>
              authClient.filterTeamReadable({
                teamId,
                objectType: access.objectType,
                objectIds,
                readRule: access.readRule.qualifiedId,
              }),
            ),
          );
          for (const { readableIds } of perChunk) {
            for (const id of readableIds) readable.add(id);
          }
          result.set(principalKey({ kind: "team", teamId }), readable);
        }),
      );
      await Promise.all(
        users.map(async (principal) => {
          const readable = new Set<string>();
          const perChunk = await Promise.all(
            chunks.map((objectIds) =>
              authClient.listAccessibleObjectIds({
                userId: principal.userId,
                userType: principal.userType,
                objectType: access.objectType,
                objectIds,
                action: "read",
                hasGlobalAccess: globalHolders.has(principal.userId),
              }),
            ),
          );
          for (const ids of perChunk) for (const id of ids) readable.add(id);
          result.set(principal.userId, readable);
        }),
      );
      return result;
    },
  };
}

/** Which principals hold the global read rule (or manage, implying read). */
async function resolveGlobalReaders({
  principals,
  readRule,
  manageRuleId,
  authClient,
}: {
  principals: readonly NotificationUserReadPrincipal[];
  readRule: CatalogReadRule;
  manageRuleId: string;
  authClient: CatalogNotificationAuthClient;
}): Promise<Set<string>> {
  const holders = new Set<string>();
  const unknown: string[] = [];
  for (const p of principals) {
    if (p.accessRules === undefined) {
      unknown.push(p.userId);
    } else if (isAccessRuleSatisfied(p.accessRules, readRule)) {
      holders.add(p.userId);
    }
  }
  if (unknown.length > 0) {
    const readRuleId = readRule.qualifiedId;
    const [readers, managers] = await Promise.all([
      authClient.filterUsersByAccessRule({
        userIds: unknown,
        accessRule: readRuleId,
      }),
      authClient.filterUsersByAccessRule({
        userIds: unknown,
        accessRule: manageRuleId,
      }),
    ]);
    for (const id of [...readers, ...managers]) holders.add(id);
  }
  return holders;
}
