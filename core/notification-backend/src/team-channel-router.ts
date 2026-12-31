import { unknownName } from "@checkstack/common";
import { ORPCError } from "@orpc/server";
import { and, desc, eq } from "drizzle-orm";
import {
  implementContract,
  notFound,
  type SafeDatabase,
} from "@checkstack/backend-api";
import {
  FOLLOW_EVERYTHING,
  refKey,
  type NotificationContract,
} from "@checkstack/notification-common";
import * as schema from "./schema";
import {
  computeFollowStates,
  filterByAlertTypeRules,
  filterTeamRecipientsByReadAccess,
  invalidAlertTypeIds,
  loadAlertTypeSummaries,
  loadFollowGraph,
  loadLabels,
} from "./follow-engine";
import type { NotificationResourceAccessResolver } from "@checkstack/notification-backend-api";
import type { TeamChannelAuthClient, TeamChannelService } from "./team-channels";

type NotificationImplementer = ReturnType<typeof implementContract<NotificationContract>>;

/**
 * Handlers of the team channel procedures (`teamChannelProcedures`). The two
 * list reads authorize through `canViewTeamChannels` (team members too); every
 * other one through `canManageTeamChannels` (see `team-channel-access.ts` and
 * the contract's `accessNote`).
 */
export function createTeamChannelHandlers({
  os,
  database,
  teamChannels,
  authClient,
  getResourceAccessResolver,
  onAccessError,
}: {
  os: NotificationImplementer;
  database: SafeDatabase<typeof schema>;
  teamChannels: TeamChannelService;
  authClient: TeamChannelAuthClient;
  getResourceAccessResolver: (
    targetTypeId: string,
  ) => NotificationResourceAccessResolver | undefined;
  onAccessError: (error: unknown) => void;
}) {
  /** Whether the TEAM may read one resource (fails closed, like delivery). */
  const teamCanRead = async ({
    teamId,
    targetTypeId,
    resourceKey,
  }: {
    teamId: string;
    targetTypeId: string;
    resourceKey: string;
  }): Promise<boolean> => {
    const subject = { targetTypeId, resourceKey };
    const graph = await loadFollowGraph({ db: database, subjects: [subject] });
    const allowed = await filterTeamRecipientsByReadAccess({
      recipients: new Map([[teamId, [subject]]]),
      graph,
      resolverFor: getResourceAccessResolver,
      onError: onAccessError,
    });
    return allowed.includes(teamId);
  };

  return {
    getTeamChannelAccess: os.getTeamChannelAccess.handler(async ({ input, context }) =>
      teamChannels.accessOf({ user: context.user, teamId: input.teamId }),
    ),

    listTeamChannelStrategies: os.listTeamChannelStrategies.handler(
      async ({ input, context }) => {
        await teamChannels.authorize({ user: context.user, teamId: input.teamId });
        return teamChannels.listStrategies();
      },
    ),

    searchTeamDestinations: os.searchTeamDestinations.handler(async ({ input, context }) => {
      await teamChannels.authorize({ user: context.user, teamId: input.teamId });
      return teamChannels.search({
        strategyQualifiedId: input.strategyQualifiedId,
        query: input.query,
      });
    }),

    listTeamChannels: os.listTeamChannels.handler(async ({ input, context }) => {
      await teamChannels.authorizeView({ user: context.user, teamId: input.teamId });
      // The stored address prefills a manager's edit; read-only members get
      // none of it (a webhook URL is a credential even when not marked secret).
      const { canManage } = await teamChannels.accessOf({
        user: context.user,
        teamId: input.teamId,
      });
      return teamChannels.list({ teamId: input.teamId, includeAddress: canManage });
    }),

    getTeamChannel: os.getTeamChannel.handler(async ({ input, context }) =>
      teamChannels.getVisible({ user: context.user, id: input.id }),
    ),

    createTeamChannel: os.createTeamChannel.handler(async ({ input, context }) =>
      teamChannels.create({ user: context.user, input }),
    ),

    updateTeamChannel: os.updateTeamChannel.handler(async ({ input, context }) =>
      teamChannels.update({ user: context.user, input }),
    ),

    deleteTeamChannel: os.deleteTeamChannel.handler(async ({ input, context }) => {
      await teamChannels.remove({ user: context.user, id: input.id });
    }),

    sendTeamChannelCode: os.sendTeamChannelCode.handler(async ({ input, context }) => {
      const { row, teamName } = await teamChannels.authorizeChannel({
        user: context.user,
        id: input.id,
      });
      return teamChannels.sendCode({ user: context.user, row, teamName });
    }),

    confirmTeamChannel: os.confirmTeamChannel.handler(async ({ input, context }) => {
      const { row } = await teamChannels.authorizeChannel({
        user: context.user,
        id: input.id,
      });
      return teamChannels.confirm({
        user: context.user,
        row,
        challengeId: input.challengeId,
        code: input.code,
      });
    }),

    getTeamFollowStates: os.getTeamFollowStates.handler(async ({ input, context }) => {
      await teamChannels.authorize({ user: context.user, teamId: input.teamId });
      return computeFollowStates({
        db: database,
        teamId: input.teamId,
        items: input.items,
        alertTypes: await loadAlertTypeSummaries({ db: database }),
      });
    }),

    setTeamFollow: os.setTeamFollow.handler(async ({ input, context }) => {
      await teamChannels.authorize({ user: context.user, teamId: input.teamId });
      if (
        input.targetTypeId === FOLLOW_EVERYTHING.targetTypeId &&
        input.resourceKey === FOLLOW_EVERYTHING.resourceKey
      ) {
        throw new ORPCError("BAD_REQUEST", {
          message:
            "A team cannot follow everything: follow the systems or groups the team can read.",
        });
      }
      const [target] = await database
        .select({ id: schema.notificationTargets.targetTypeId })
        .from(schema.notificationTargets)
        .where(eq(schema.notificationTargets.targetTypeId, input.targetTypeId))
        .limit(1);
      const readable =
        target !== undefined &&
        (await teamCanRead({
          teamId: input.teamId,
          targetTypeId: input.targetTypeId,
          resourceKey: input.resourceKey,
        }));
      if (!readable) {
        throw notFound({
          what: "Resource",
          message: `The team cannot read ${input.targetTypeId}/${input.resourceKey}`,
        });
      }
      const summaries = await loadAlertTypeSummaries({ db: database });
      const invalid = invalidAlertTypeIds({
        alertTypeIds: input.setting.alertTypeIds,
        targetTypeId: input.targetTypeId,
        summaries,
      });
      if (invalid.length > 0) {
        throw new ORPCError("BAD_REQUEST", {
          message: `These alert types cannot be followed on ${input.targetTypeId}: ${invalid.join(", ")}`,
        });
      }
      // Rule-gated kinds named explicitly need a current manager holding the
      // rule now (delivery re-checks it at send time).
      if (input.setting.mode === "follow" && input.setting.alertTypeIds !== null) {
        const gated = summaries.filter(
          (s) =>
            input.setting.alertTypeIds?.includes(s.alertTypeId) &&
            (s.readRuleIds ?? []).length > 0,
        );
        const unvouched: string[] = [];
        for (const summary of gated) {
          const ok = await filterByAlertTypeRules({
            ids: [input.teamId],
            readRuleIds: summary.readRuleIds ?? [],
            holdersOf: async ({ ids, ruleId }) => {
              const vouched = await authClient.filterTeamsVouchedByManagers({
                teamIds: ids,
                accessRule: ruleId,
              });
              return vouched.teamIds;
            },
            onError: onAccessError,
          });
          if (ok.length === 0) unvouched.push(summary.title);
        }
        if (unvouched.length > 0) {
          throw new ORPCError("BAD_REQUEST", {
            message: `No current manager of this team may see ${unvouched.join(", ")}, so the team cannot receive them.`,
          });
        }
      }
      const caller = context.user;
      const createdBy =
        caller && "id" in caller && typeof caller.id === "string" ? caller.id : "service";
      const values = {
        mode: input.setting.mode,
        alertTypeIds:
          input.setting.alertTypeIds === null ? null : [...new Set(input.setting.alertTypeIds)],
        minImportance: input.setting.minImportance,
        environmentIds:
          input.setting.environmentIds === null || input.setting.environmentIds === undefined
            ? null
            : [...new Set(input.setting.environmentIds)],
        includeUnscoped: input.setting.includeUnscoped ?? true,
        label: input.label ?? null,
        updatedAt: new Date(),
      };
      await database
        .insert(schema.notificationTeamFollows)
        .values({
          teamId: input.teamId,
          targetTypeId: input.targetTypeId,
          resourceKey: input.resourceKey,
          createdBy,
          ...values,
        })
        .onConflictDoUpdate({
          target: [
            schema.notificationTeamFollows.teamId,
            schema.notificationTeamFollows.targetTypeId,
            schema.notificationTeamFollows.resourceKey,
          ],
          set: input.label === undefined ? { ...values, label: undefined } : values,
        });
    }),

    unfollowTeam: os.unfollowTeam.handler(async ({ input, context }) => {
      await teamChannels.authorize({ user: context.user, teamId: input.teamId });
      await database
        .delete(schema.notificationTeamFollows)
        .where(
          and(
            eq(schema.notificationTeamFollows.teamId, input.teamId),
            eq(schema.notificationTeamFollows.targetTypeId, input.targetTypeId),
            eq(schema.notificationTeamFollows.resourceKey, input.resourceKey),
          ),
        );
    }),

    listTeamFollows: os.listTeamFollows.handler(async ({ input, context }) => {
      await teamChannels.authorizeView({ user: context.user, teamId: input.teamId });
      const rows = await database
        .select()
        .from(schema.notificationTeamFollows)
        .where(eq(schema.notificationTeamFollows.teamId, input.teamId))
        .orderBy(desc(schema.notificationTeamFollows.updatedAt));
      const [labels, targets] = await Promise.all([
        loadLabels({ db: database, nodes: rows }),
        database
          .select({
            targetTypeId: schema.notificationTargets.targetTypeId,
            resourceKind: schema.notificationTargets.resourceKind,
          })
          .from(schema.notificationTargets),
      ]);
      const kindOf = new Map(targets.map((t) => [t.targetTypeId, t.resourceKind]));
      return rows.map((row) => ({
        targetTypeId: row.targetTypeId,
        resourceKey: row.resourceKey,
        mode: row.mode,
        alertTypeIds: row.alertTypeIds,
        minImportance: row.minImportance,
        environmentIds: row.environmentIds,
        includeUnscoped: row.includeUnscoped,
        label: labels.get(refKey(row)) ?? row.label ?? unknownName({ thing: "item" }),
        targetLabel: kindOf.get(row.targetTypeId) ?? unknownName({ thing: "kind" }),
        updatedAt: row.updatedAt,
      }));
    }),
  };
}
