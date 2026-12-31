import { ORPCError } from "@orpc/server";
import { resolvePolicyPeople } from "./policy-people";
import { unknownProblemKinds } from "./policy-kinds";
import {
  emitResourceLifecycle,
  implementContract,
  notFound,
  readScopeOf,
  readScopeSql,
  resolveCallerReadScope,
  type AuthUser,
  type ContractRouter,
} from "@checkstack/backend-api";
import {
  extractErrorMessage,
  filterIdsByReadScope,
  resolveText,
  type Logger,
  unknownName,
  noLongerExistsText,
} from "@checkstack/common";
import { secretsAccess } from "@checkstack/secrets-common";
import {
  computeScheduleSegments,
  oncallAccess,
  oncallContract,
  oncallResourceTypes,
  segmentsToShifts,
  type OnCallUser,
  type Schedule,
} from "@checkstack/oncall-common";
import type { SystemAccessResolver } from "@checkstack/triage-backend-api";
import {
  attachCallerOf,
  canAttachToTeam,
  canTargetTeam,
  canTargetUser,
  keepReadableSources,
  unreadableIds,
} from "./attach-access";
import { changedFieldsOf, emitAttachmentsChanged } from "./lifecycle";
import {
  canAcknowledgeNotified,
  filterReadablePages,
  listReadablePages,
} from "./page-access";
import {
  attachedSystemIdsOf,
  computePolicyWarnings,
  unreachableWarnings,
} from "./policy-warnings";
import {
  decideServiceSecret,
  serviceSecretDenial,
  usableServiceSecrets,
} from "./service-secret-access";
import { checkPageLinks, type PageLinkReader } from "./page-links";
import type { PageStore } from "./page-store";
import type { PageViews } from "./page-views";
import type { PagingService } from "./paging-service";
import type { OnCallDirectory, OnCallResolver } from "./on-call";
import type { createProviderHandlers } from "./provider-router";
import type { createPagingSyncHandlers } from "./paging-sync-router";
import type { ScheduleProviderRegistry } from "./providers";
import type { ProviderLookup } from "./validation";
import * as schema from "./schema";
import { AttachmentReferenceError, type OncallService } from "./service";
import {
  duplicateParticipantIssue,
  participantIdsOf,
  policyTargetsOf,
  providerChangeIssue,
  scheduleInputIssue,
} from "./validation";

const os = implementContract(oncallContract);

const now = (): Date => new Date();

const badRequest = (message: string): ORPCError<"BAD_REQUEST", undefined> =>
  new ORPCError("BAD_REQUEST", { message });

const forbidden = (message: string): ORPCError<"FORBIDDEN", undefined> =>
  new ORPCError("FORBIDDEN", { message });

/** The caller's read scopes on schedules and policies. */
async function sourceScopes({
  context,
}: {
  context: Parameters<typeof resolveCallerReadScope>[0]["context"];
}) {
  const [scheduleScope, policyScope] = await Promise.all([
    resolveCallerReadScope({ context, rule: oncallAccess.schedule.read }),
    resolveCallerReadScope({ context, rule: oncallAccess.policy.read }),
  ]);
  return { scheduleScope, policyScope };
}

/** What the router asks of the auth plugin about one team and one user. */
export interface TeamAccessReader {
  membership(args: {
    userId: string;
    teamId: string;
  }): Promise<{ isManager: boolean; isMember: boolean; teamExists: boolean }>;
  /** Whether the user manages at least one team (the user directory boundary). */
  managesAnyTeam(args: { userId: string }): Promise<boolean>;
}

/** The caller must be able to READ every schedule the write refers to. */
async function assertScheduleReadable({
  context,
  ids,
}: {
  context: Parameters<typeof resolveCallerReadScope>[0]["context"];
  ids: string[];
}): Promise<void> {
  if (ids.length === 0) return;
  const scope = await resolveCallerReadScope({
    context,
    rule: oncallAccess.schedule.read,
  });
  if (unreadableIds({ scope, ids }).length > 0) {
    throw forbidden("You cannot read one of the schedules this refers to.");
  }
}

async function assertPolicyReadable({
  context,
  id,
}: {
  context: Parameters<typeof resolveCallerReadScope>[0]["context"];
  /** Null or `undefined` (unchanged): nothing new is referenced. */
  id: string | null | undefined;
}): Promise<void> {
  if (!id) return;
  const scope = await resolveCallerReadScope({
    context,
    rule: oncallAccess.policy.read,
  });
  if (unreadableIds({ scope, ids: [id] }).length > 0) {
    throw forbidden("You cannot read the escalation policy this refers to.");
  }
}

/** Run `check` and turn an attachment reference failure into a 400. */
async function attachmentWrite<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof AttachmentReferenceError) {
      throw badRequest(`The ${error.reference} does not exist.`);
    }
    throw error;
  }
}

/** Top-level fields of an update that count as a change, for `changedFields`. */
const SCHEDULE_FIELDS = [
  "name",
  "description",
  "timeZone",
  "providerId",
  "providerConfigRef",
  "externalScheduleId",
  "layers",
] as const;
const POLICY_FIELDS = [
  "name",
  "description",
  "repeatCount",
  "levels",
  "minSeverity",
  "problemKindIds",
] as const;

export function createOncallRouter({
  service,
  resolver,
  directory,
  providers,
  providerHandlers,
  pagingSyncHandlers,
  onSystemChanged,
  paging,
  pageStore,
  pageViews,
  systemAccess,
  teamAccess,
  secretNames,
  installedProblemKinds,
  usersWithOperate,
  usersWithTeamOperate,
  usersWithoutAlertChannel,
  pageLinkReader,
}: {
  service: OncallService;
  resolver: OnCallResolver;
  directory: OnCallDirectory;
  providers: ScheduleProviderRegistry;
  paging: PagingService;
  pageStore: PageStore;
  pageViews: PageViews;
  /** Reads problems and incidents as the caller of this request. */
  pageLinkReader: (args: {
    context: { user?: AuthUser; requestHeaders?: Headers };
  }) => PageLinkReader;
  /** Which systems a non-global caller may read (team grants). */
  systemAccess: SystemAccessResolver;
  teamAccess: TeamAccessReader;
  /** Every secret name that exists (names only), from the secrets platform. */
  secretNames: () => Promise<string[]>;
  /** The ids of the problem kinds installed on this instance. */
  installedProblemKinds: () => Promise<string[]>;
  /** Of these users, the ones no channel outside the app can reach. */
  usersWithoutAlertChannel: (args: { userIds: string[] }) => Promise<string[]>;
  /** Of these users, the ones holding the page operate rule (auth plugin). */
  usersWithOperate: (args: { userIds: string[] }) => Promise<string[]>;
  /**
   * Of these users, the ones with a team Responder-or-higher grant on at least
   * one of `systemIds` (null: on any system) (auth plugin).
   */
  usersWithTeamOperate: (args: {
    userIds: string[];
    systemIds: string[] | null;
  }) => Promise<string[]>;
  /** External-provider procedures (`createProviderHandlers`). */
  providerHandlers: ReturnType<typeof createProviderHandlers>;
  /** Paging-sync procedures (`createPagingSyncHandlers`). */
  pagingSyncHandlers: ReturnType<typeof createPagingSyncHandlers>;
  /** Called after a write that changes who is on call (phase 2 hooks in here). */
  onSystemChanged?: (args: { scheduleId?: string }) => Promise<void>;
}): ContractRouter<typeof oncallContract> {
  const lookupProvider: ProviderLookup = (id) => {
    const provider = providers.get(id);
    return provider
      ? { kind: provider.kind, mirrorsSchedules: provider.capabilities.shifts }
      : undefined;
  };
  const providerLabelOf = (id: string): string => {
    const provider = providers.get(id);
    return provider ? resolveText(provider.definition.label) : unknownName({ thing: "provider" });
  };

  async function assertUsersExist({ ids }: { ids: string[] }): Promise<void> {
    if (ids.length === 0) return;
    const names = await directory.userNames({ ids });
    const unknown = ids.filter((id) => (names.get(id) ?? null) === null);
    if (unknown.length > 0) {
      throw badRequest(
        `Unknown user${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}.`,
      );
    }
  }

  async function peopleOf({ ids }: { ids: string[] }): Promise<OnCallUser[]> {
    const unique = [...new Set(ids)];
    const names = await directory.userNames({ ids: unique });
    return unique.map((id) => ({ userId: id, name: names.get(id) ?? null }));
  }

  /** A policy names installed problem kinds, or ones it already had. */
  async function assertProblemKinds({
    requested,
    policyId,
  }: {
    requested: string[] | null | undefined;
    policyId?: string;
  }): Promise<void> {
    if (!requested) return;
    const stored = policyId
      ? await service.policyAlertFilters({ ids: [policyId] })
      : undefined;
    const unknown = unknownProblemKinds({
      requested,
      stored: (policyId && stored?.get(policyId)?.problemKindIds) || null,
      installed: await installedProblemKinds(),
    });
    if (unknown.length > 0) {
      throw badRequest(
        `Unknown problem kind${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}. Use the ids of problems.listProblemKinds.`,
      );
    }
  }

  /**
   * Every target of a policy must exist AND be readable by the caller: a
   * policy manager must not be able to point a policy at (and so page the
   * people of) a schedule or team they cannot see. Users are any user.
   */
  async function assertPolicyTargets({
    levels,
    context,
  }: {
    levels: Parameters<typeof policyTargetsOf>[0]["levels"];
    context: Parameters<typeof resolveCallerReadScope>[0]["context"];
  }): Promise<void> {
    const { scheduleIds, userIds, teamIds } = policyTargetsOf({ levels });
    const found = await service.listSchedulesByIds({ ids: scheduleIds });
    const missing = scheduleIds.filter((id) => !found.some((s) => s.id === id));
    if (missing.length > 0) {
      throw badRequest(`Unknown schedule: ${missing.join(", ")}.`);
    }
    await assertScheduleReadable({ context, ids: scheduleIds });
    await assertUsersExist({ ids: userIds });
    const caller = attachCallerOf(context.user);
    if (userIds.length > 0) {
      const managesAnyTeam =
        caller.kind === "user"
          ? await teamAccess.managesAnyTeam({ userId: caller.userId })
          : false;
      const refused = userIds.filter(
        (targetUserId) =>
          !canTargetUser({ caller, targetUserId, managesAnyTeam }),
      );
      if (refused.length > 0) {
        throw forbidden(
          "You cannot use one of these people as an escalation target: you may not read the user directory.",
        );
      }
    }
    for (const teamId of teamIds) {
      if ((await directory.targetName({ kind: "team", id: teamId })) === null) {
        throw badRequest(noLongerExistsText({ thing: "team" }));
      }
      const membership =
        caller.kind === "user"
          ? await teamAccess.membership({ userId: caller.userId, teamId })
          : { isManager: false, isMember: false, teamExists: true };
      const verdict = canTargetTeam({
        caller,
        isMember: membership.isMember || membership.isManager,
        teamExists: membership.teamExists,
      });
      if (verdict !== "allowed") {
        throw forbidden(
          "You cannot use one of these teams as an escalation target.",
        );
      }
    }
  }

  /**
   * The alert service key named on an attachment must be a secret the caller
   * may use (see `decideServiceSecret`), and only a schedule whose provider
   * can raise alerts takes one: the key is pinned to that provider
   * connection and never sent anywhere else.
   */
  async function assertServiceSecretUsable({
    context,
    targetKind,
    targetId,
    scheduleId,
    secretName: requested,
  }: {
    context: Parameters<typeof resolveCallerReadScope>[0]["context"];
    targetKind: Parameters<
      OncallService["externalServiceSecretOfTarget"]
    >[0]["targetKind"];
    targetId: string;
    scheduleId: string;
    /** `undefined`: the stored one stays, and must fit the new schedule. */
    secretName: string | null | undefined;
  }): Promise<void> {
    if (requested === null) return;
    const previous = await service.externalServiceSecretOfTarget({
      targetKind,
      targetId,
    });
    const secretName = requested ?? previous;
    if (!secretName) return;
    const secretReadScope = await resolveCallerReadScope({
      context,
      rule: secretsAccess.secret.read,
    });
    const existingSecrets = await secretNames();
    const verdict = decideServiceSecret({
      caller: attachCallerOf(context.user),
      secretName,
      previousSecretName: previous,
      secretReadScope,
      secretExists: existingSecrets.includes(secretName),
    });
    if (!verdict.allowed) {
      throw verdict.reason === "unknown-secret"
        ? badRequest(serviceSecretDenial({ reason: verdict.reason }))
        : forbidden(serviceSecretDenial({ reason: verdict.reason }));
    }
    const schedule = await service.getScheduleRow({ id: scheduleId });
    if (!schedule || !providers.get(schedule.providerId)?.capabilities.alerts) {
      throw badRequest(
        "This schedule's provider cannot raise alerts, so it takes no service key secret.",
      );
    }
  }

  /** Flag the pages the caller was paged on (one set-based read). */
  async function markNotifiedMe<T extends { id: string }>({
    views,
    userId,
  }: {
    views: T[];
    userId: string | null;
  }): Promise<Array<T & { notifiedMe: boolean }>> {
    const notified = userId
      ? await pageStore.pageIdsNotifiedTo({
          userId,
          pageIds: views.map((v) => v.id),
        })
      : new Set<string>();
    return views.map((view) => ({
      ...view,
      notifiedMe: notified.has(view.id),
    }));
  }

  async function warningsOf({
    levels,
    policyId,
  }: {
    levels: Parameters<typeof policyTargetsOf>[0]["levels"];
    /** The stored policy, when there is one (its attachments scope the team check). */
    policyId?: string;
  }) {
    const attachments = policyId
      ? await service.listAttachmentsForPolicy({ policyId })
      : [];
    return computePolicyWarnings({
      levels,
      attachedSystemIds: await attachedSystemIdsOf({
        attachments,
        groupMembership: () => directory.groupMembership(),
        systemIdsOfTeams: ({ teamIds }) =>
          directory.systemIdsOfTeams({ teamIds }),
      }),
      usersWithOperate,
      usersWithTeamOperate,
      usersWithoutAlertChannel,
      userNames: ({ ids }) => directory.userNames({ ids }),
      nativeScheduleParticipants: async ({ scheduleIds }) => {
        const schedules = await service.listSchedulesByIds({
          ids: scheduleIds,
        });
        const native = schedules.filter((s) =>
          providers.isBuiltin(s.providerId),
        );
        const layers = await Promise.all(
          native.map((s) => service.listLayers({ scheduleId: s.id })),
        );
        return layers.flat().flatMap((layer) => layer.participants);
      },
    });
  }

  /**
   * The warnings of a policy that was just stored. A lookup that fails must not
   * report the save as failed; the editor asks for the warnings again itself.
   */
  async function warningsAfterSave({
    logger,
    ...policy
  }: Parameters<typeof warningsOf>[0] & { logger: Pick<Logger, "warn"> }) {
    try {
      return await warningsOf(policy);
    } catch (error) {
      logger.warn(
        `The escalation policy is saved, but who it reaches could not be checked: ${extractErrorMessage(error)}`,
      );
      return [];
    }
  }

  async function nativeScheduleOrFail({
    id,
    forWhat,
  }: {
    id: string;
    forWhat: string;
  }): Promise<Schedule> {
    const schedule = await service.getScheduleRow({ id });
    if (!schedule) throw notFound({ what: "Schedule" });
    if (!providers.isBuiltin(schedule.providerId)) {
      throw badRequest(
        `${forWhat} are managed in ${providerLabelOf(schedule.providerId)} for this schedule.`,
      );
    }
    return schedule;
  }

  return os.router({
    ...providerHandlers,
    ...pagingSyncHandlers,

    // ========================================================================
    // Schedules
    // ========================================================================

    listSchedules: os.listSchedules.handler(async ({ context }) =>
      service.listSchedules({
        scope: readScopeSql({
          scope: readScopeOf({ context }),
          column: schema.schedules.id,
        }),
      }),
    ),

    getSchedule: os.getSchedule.handler(async ({ input }) => {
      const schedule = await service.getScheduleRow({ id: input.id });
      if (!schedule) return null;
      const [layers, overrides] = await Promise.all([
        service.listLayers({ scheduleId: schedule.id }),
        service.listOverrides({ scheduleId: schedule.id, since: now() }),
      ]);
      const people = await peopleOf({
        ids: [
          ...layers.flatMap((l) => l.participants),
          ...overrides.map((o) => o.userId),
        ],
      });
      return { ...schedule, layers, overrides, people };
    }),

    createSchedule: os.createSchedule.handler(async ({ input, context }) => {
      const issue =
        scheduleInputIssue({
          providerId: input.providerId,
          externalScheduleId: input.externalScheduleId,
          layers: input.layers,
          lookupProvider,
        }) ?? duplicateParticipantIssue({ layers: input.layers });
      if (issue) throw badRequest(issue);
      await assertUsersExist({
        ids: participantIdsOf({ layers: input.layers }),
      });
      const created = await service.createSchedule({
        input,
        onWritten: async ({ tx, result }) => {
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            event: "created",
            resourceType: oncallResourceTypes.schedule,
            ids: [result.id],
            tx,
          });
        },
      });
      await onSystemChanged?.({ scheduleId: created.id });
      return created;
    }),

    updateSchedule: os.updateSchedule.handler(async ({ input, context }) => {
      const existing = await service.getScheduleRow({ id: input.id });
      if (!existing) throw notFound({ what: "Schedule" });
      const nextProviderId = input.providerId ?? existing.providerId;
      const issue =
        providerChangeIssue({
          currentProviderId: existing.providerId,
          requestedProviderId: input.providerId,
          providerConfigRef: input.providerConfigRef,
          externalScheduleId: input.externalScheduleId,
          lookupProvider,
        }) ??
        scheduleInputIssue({
          providerId: nextProviderId,
          externalScheduleId:
            input.externalScheduleId === undefined
              ? existing.externalScheduleId
              : input.externalScheduleId,
          layers: input.layers,
          lookupProvider,
        }) ??
        (input.layers
          ? duplicateParticipantIssue({ layers: input.layers })
          : null);
      if (issue) throw badRequest(issue);
      if (input.layers) {
        await assertUsersExist({
          ids: participantIdsOf({ layers: input.layers }),
        });
      }
      const updated = await service.updateSchedule({
        input,
        onWritten: async ({ tx, result }) => {
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            event: "updated",
            resourceType: oncallResourceTypes.schedule,
            ids: [result.id],
            changedFields: changedFieldsOf({ input, fields: SCHEDULE_FIELDS }),
            tx,
          });
        },
      });
      if (!updated) throw notFound({ what: "Schedule" });
      await onSystemChanged?.({ scheduleId: updated.id });
      return updated;
    }),

    deleteSchedule: os.deleteSchedule.handler(async ({ input, context }) => {
      const { deleted: success } = await service.deleteScheduleDetailed({
        id: input.id,
        onWritten: async ({ tx, result }) => {
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            event: "deleted",
            resourceType: oncallResourceTypes.schedule,
            ids: [input.id],
            tx,
          });
          // The levels that named the schedule lost a target.
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            event: "updated",
            resourceType: oncallResourceTypes.policy,
            ids: result.affectedPolicyIds,
            changedFields: ["levels"],
            tx,
          });
        },
      });
      if (success) {
        await onSystemChanged?.({ scheduleId: input.id });
      }
      return { success };
    }),

    addOverride: os.addOverride.handler(async ({ input, context }) => {
      await nativeScheduleOrFail({
        id: input.scheduleId,
        forWhat: "Overrides",
      });
      await assertUsersExist({ ids: [input.userId] });
      const override = await service.addOverride({
        ...input,
        onWritten: async ({ tx }) => {
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            event: "updated",
            resourceType: oncallResourceTypes.schedule,
            ids: [input.scheduleId],
            changedFields: ["overrides"],
            tx,
          });
        },
      });
      await onSystemChanged?.({ scheduleId: input.scheduleId });
      return override;
    }),

    removeOverride: os.removeOverride.handler(async ({ input, context }) => {
      const success = await service.removeOverride({
        ...input,
        onWritten: async ({ tx }) => {
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            event: "updated",
            resourceType: oncallResourceTypes.schedule,
            ids: [input.scheduleId],
            changedFields: ["overrides"],
            tx,
          });
        },
      });
      if (success) {
        await onSystemChanged?.({ scheduleId: input.scheduleId });
      }
      return { success };
    }),

    listShifts: os.listShifts.handler(async ({ input }) => {
      const schedule = await service.getScheduleRow({ id: input.scheduleId });
      if (!schedule) throw notFound({ what: "Schedule" });
      if (!providers.isBuiltin(schedule.providerId)) {
        const { shifts, people } = await resolver.shiftsOf({
          schedule,
          from: input.from,
          to: input.to,
        });
        const named = await resolver.withNames({ people });
        return {
          final: resolver.toShifts({ shifts, people: named }),
          layers: [],
        };
      }
      const loaded = await service.loadNativeData({
        schedules: [schedule],
        from: input.from,
        to: input.to,
      });
      const data = loaded.get(schedule.id);
      const computed = computeScheduleSegments({
        layers: data?.layers ?? [],
        overrides: data?.overrides ?? [],
        timeZone: schedule.timeZone,
        from: input.from,
        to: input.to,
      });
      const finalShifts = segmentsToShifts({ segments: computed.final });
      const layerShifts = computed.layers.map((layer) => ({
        layerId: layer.layerId,
        name: layer.name,
        shifts: segmentsToShifts({ segments: layer.segments }),
      }));
      const ids = [
        ...finalShifts.map((s) => s.userId),
        ...layerShifts.flatMap((l) => l.shifts.map((s) => s.userId)),
      ];
      const named = await peopleOf({ ids });
      const people = new Map(named.map((p) => [p.userId as string, p]));
      return {
        final: resolver.toShifts({ shifts: finalShifts, people }),
        layers: layerShifts.map((layer) => ({
          layerId: layer.layerId,
          name: layer.name,
          shifts: resolver.toShifts({ shifts: layer.shifts, people }),
        })),
      };
    }),

    myShifts: os.myShifts.handler(async ({ input, context }) => {
      const user = context.user;
      if (!user || user.type !== "user") return [];
      const scope = await resolveCallerReadScope({
        context,
        rule: oncallAccess.schedule.read,
      });
      const [nativeIds, external] = await Promise.all([
        service.listNativeScheduleIdsOfUser({
          userId: user.id,
          since: input.from,
        }),
        service.listExternalSchedules(),
      ]);
      const candidates = [
        ...(await service.listSchedulesByIds({ ids: nativeIds })),
        ...external,
      ];
      const readable = new Set(
        filterIdsByReadScope({ scope, ids: candidates.map((s) => s.id) }),
      );
      const out: Array<{
        scheduleId: string;
        scheduleName: string;
        start: Date;
        end: Date;
      }> = [];
      await Promise.all(
        candidates
          .filter((s) => readable.has(s.id))
          .map(async (schedule) => {
            // A schedule that cannot be read (provider missing or down) is
            // left out: it must not fail the whole list.
            const { shifts } = await resolver
              .shiftsOf({ schedule, from: input.from, to: input.to })
              .catch(() => ({ shifts: [] }));
            for (const shift of shifts) {
              if (shift.userId !== user.id) continue;
              out.push({
                scheduleId: schedule.id,
                scheduleName: schedule.name,
                start: shift.start,
                end: shift.end,
              });
            }
          }),
      );
      return out.toSorted((a, b) => a.start.getTime() - b.start.getTime());
    }),

    // ========================================================================
    // Who is on call
    // ========================================================================

    whoIsOnCallForSchedules: os.whoIsOnCallForSchedules.handler(
      async ({ input }) => ({
        schedules: await resolver.currentForSchedules({
          scheduleIds: input.scheduleIds,
          at: input.at ?? now(),
        }),
      }),
    ),

    whoIsOnCallForSystem: os.whoIsOnCallForSystem.handler(
      async ({ input, context }) =>
        keepReadableSources({
          result: await resolver.resolveForSystem({
            systemId: input.systemId,
            at: input.at ?? now(),
          }),
          ...(await sourceScopes({ context })),
        }),
    ),

    whoIsOnCallForGroup: os.whoIsOnCallForGroup.handler(
      async ({ input, context }) =>
        keepReadableSources({
          result: await resolver.resolveForGroup({
            groupId: input.groupId,
            at: input.at ?? now(),
          }),
          ...(await sourceScopes({ context })),
        }),
    ),

    whoIsOnCallForGroups: os.whoIsOnCallForGroups.handler(
      async ({ input, context }) => {
        const at = input.at ?? now();
        const ids = [...new Set(input.groupIds)];
        const scopes = await sourceScopes({ context });
        const results = await Promise.all(
          ids.map((groupId) => resolver.resolveForGroup({ groupId, at })),
        );
        return {
          groups: Object.fromEntries(
            ids.map((id, index) => [
              id,
              keepReadableSources({ result: results[index]!, ...scopes }),
            ]),
          ),
        };
      },
    ),

    whoIsOnCallForTeam: os.whoIsOnCallForTeam.handler(async ({ input }) =>
      resolver.resolveForTeam({ teamId: input.teamId, at: input.at ?? now() }),
    ),

    // ========================================================================
    // Attachments
    // ========================================================================

    listAttachmentsForSchedule: os.listAttachmentsForSchedule.handler(
      async ({ input }) =>
        service.listAttachmentsForSchedule({ scheduleId: input.scheduleId }),
    ),

    listUsableServiceSecrets: os.listUsableServiceSecrets.handler(
      async ({ context }) =>
        usableServiceSecrets({
          caller: attachCallerOf(context.user),
          names: await secretNames(),
          secretReadScope: await resolveCallerReadScope({
            context,
            rule: secretsAccess.secret.read,
          }),
        }),
    ),

    setSystemAttachment: os.setSystemAttachment.handler(
      async ({ input, context }) => {
        await assertScheduleReadable({ context, ids: [input.scheduleId] });
        await assertPolicyReadable({ context, id: input.policyId });
        await assertServiceSecretUsable({
          context,
          targetKind: "system",
          targetId: input.systemId,
          scheduleId: input.scheduleId,
          secretName: input.externalServiceSecret,
        });
        const { replaced: _replaced, ...attachment } = await attachmentWrite(() =>
          service.setAttachment({
            targetKind: "system",
            targetId: input.systemId,
            scheduleId: input.scheduleId,
            policyId: input.policyId,
            externalServiceSecret: input.externalServiceSecret,
            externalPriority: input.externalPriority,
            externalEscalationTarget: input.externalEscalationTarget,
            onWritten: ({ tx, result }) =>
              emitAttachmentsChanged({
                emitHook: context.emitHook,
                links: [result, result.replaced],
                tx,
              }),
          }),
        );
        await onSystemChanged?.({ scheduleId: input.scheduleId });
        return attachment;
      },
    ),

    removeSystemAttachment: os.removeSystemAttachment.handler(
      async ({ input, context }) => {
        const removed = await service.removeAttachment({
          targetKind: "system",
          targetId: input.systemId,
          onWritten: ({ tx, result }) =>
            emitAttachmentsChanged({
              emitHook: context.emitHook,
              links: result,
              tx,
            }),
        });
        if (removed.length > 0) await onSystemChanged?.({});
        return { success: removed.length > 0 };
      },
    ),

    setGroupAttachment: os.setGroupAttachment.handler(
      async ({ input, context }) => {
        await assertScheduleReadable({ context, ids: [input.scheduleId] });
        await assertPolicyReadable({ context, id: input.policyId });
        await assertServiceSecretUsable({
          context,
          targetKind: "group",
          targetId: input.groupId,
          scheduleId: input.scheduleId,
          secretName: input.externalServiceSecret,
        });
        const { replaced: _replaced, ...attachment } = await attachmentWrite(() =>
          service.setAttachment({
            targetKind: "group",
            targetId: input.groupId,
            scheduleId: input.scheduleId,
            policyId: input.policyId,
            externalServiceSecret: input.externalServiceSecret,
            externalPriority: input.externalPriority,
            externalEscalationTarget: input.externalEscalationTarget,
            onWritten: ({ tx, result }) =>
              emitAttachmentsChanged({
                emitHook: context.emitHook,
                links: [result, result.replaced],
                tx,
              }),
          }),
        );
        await onSystemChanged?.({ scheduleId: input.scheduleId });
        return attachment;
      },
    ),

    removeGroupAttachment: os.removeGroupAttachment.handler(
      async ({ input, context }) => {
        const removed = await service.removeAttachment({
          targetKind: "group",
          targetId: input.groupId,
          onWritten: ({ tx, result }) =>
            emitAttachmentsChanged({
              emitHook: context.emitHook,
              links: result,
              tx,
            }),
        });
        if (removed.length > 0) await onSystemChanged?.({});
        return { success: removed.length > 0 };
      },
    ),

    setTeamAttachment: os.setTeamAttachment.handler(
      async ({ input, context }) => {
        // Managing the schedule is not enough: the attachment decides who is
        // paged for the team's systems, so the caller must manage the team too.
        const caller = attachCallerOf(context.user);
        const membership =
          caller.kind === "user"
            ? await teamAccess.membership({
                userId: caller.userId,
                teamId: input.teamId,
              })
            : { isManager: false, isMember: false, teamExists: true };
        const verdict = canAttachToTeam({
          caller,
          isManager: membership.isManager,
          teamExists:
            membership.teamExists &&
            (await directory.targetName({ kind: "team", id: input.teamId })) !==
              null,
        });
        if (verdict === "forbidden") {
          throw forbidden(
            "You must manage this team to attach a schedule to it.",
          );
        }
        if (verdict === "team-not-found")
          throw badRequest("The team does not exist.");
        await assertScheduleReadable({ context, ids: [input.scheduleId] });
        await assertPolicyReadable({ context, id: input.policyId });
        await assertServiceSecretUsable({
          context,
          targetKind: "team",
          targetId: input.teamId,
          scheduleId: input.scheduleId,
          secretName: input.externalServiceSecret,
        });
        const { replaced: _replaced, ...attachment } = await attachmentWrite(() =>
          service.setAttachment({
            targetKind: "team",
            targetId: input.teamId,
            scheduleId: input.scheduleId,
            policyId: input.policyId,
            externalServiceSecret: input.externalServiceSecret,
            externalPriority: input.externalPriority,
            externalEscalationTarget: input.externalEscalationTarget,
            onWritten: ({ tx, result }) =>
              emitAttachmentsChanged({
                emitHook: context.emitHook,
                links: [result, result.replaced],
                tx,
              }),
          }),
        );
        await onSystemChanged?.({ scheduleId: input.scheduleId });
        return attachment;
      },
    ),

    removeTeamAttachment: os.removeTeamAttachment.handler(async ({ input, context }) => {
      const removed = await service.removeAttachment({
        targetKind: "team",
        targetId: input.teamId,
        scheduleId: input.scheduleId,
        onWritten: ({ tx, result }) =>
          emitAttachmentsChanged({
            emitHook: context.emitHook,
            links: result,
            tx,
          }),
      });
      const success = removed.length > 0;
      if (success) await onSystemChanged?.({ scheduleId: input.scheduleId });
      return { success };
    }),

    // ========================================================================
    // Pages
    // ========================================================================

    listPages: os.listPages.handler(async ({ input, context }) => {
      const principal = context.user;
      if (!principal) return [];
      const rows = await listReadablePages({
        principal,
        filter: input.filter,
        systemId: input.systemId,
        limit: input.limit,
        store: pageStore,
        resolver: systemAccess,
      });
      const views = await pageViews.toPages({ rows });
      return markNotifiedMe({
        views,
        userId: principal.type === "user" ? principal.id : null,
      });
    }),

    getPage: os.getPage.handler(async ({ input, context }) => {
      const principal = context.user;
      if (!principal) return null;
      const row = await pageStore.getPage({ id: input.pageId });
      if (!row) return null;
      const [readable] = await filterReadablePages({
        principal,
        pages: [row],
        resolver: systemAccess,
      });
      if (!readable) return null;
      const detail = await pageViews.toDetail({ row: readable });
      const [page] = await markNotifiedMe({
        views: [detail.page],
        userId: principal.type === "user" ? principal.id : null,
      });
      return { ...detail, page: page ?? detail.page };
    }),

    pageSystem: os.pageSystem.handler(async ({ input, context }) => {
      const user = context.user;
      // Access was checked on the system only: what the page links to is read
      // as the caller and must belong to that system.
      const links = await checkPageLinks({
        systemId: input.systemId,
        problemId: input.problemId,
        incidentId: input.incidentId,
        reader: pageLinkReader({ context }),
      });
      if (!links.allowed) throw badRequest(links.reason);
      const result = await paging.openPage({
        systemId: input.systemId,
        problemId: input.problemId ?? null,
        incidentId: input.incidentId ?? null,
        title: input.message,
        source: user?.type === "user" ? "manual" : "automation",
        openedByUserId: user?.type === "user" ? user.id : null,
        requirePolicy: false,
      });
      switch (result.kind) {
        case "unattached": {
          throw badRequest(
            "Nobody is on call for this system: attach a schedule to the system, its group or its team first.",
          );
        }
        case "unknown": {
          throw badRequest(
            `Who is on call could not be determined. ${result.reason}`,
          );
        }
        case "filtered": {
          // Only automatic alerts give the problem to the policy's filter.
          throw new Error("A person's alert is never filtered");
        }
        case "no-policy": {
          throw badRequest("This system has no escalation policy.");
        }
        case "closed": {
          throw badRequest(
            "This problem is already resolved. Send the alert without it.",
          );
        }
        case "existing": {
          return { pageId: result.pageId, created: false };
        }
        case "opened": {
          return { pageId: result.pageId, created: true };
        }
      }
    }),

    acknowledgePage: os.acknowledgePage.handler(async ({ input, context }) => {
      const page = await pageStore.getPage({ id: input.pageId });
      // The access decision was made on `systemId`; the page must be that system's.
      if (!page || page.systemId !== input.systemId)
        throw notFound({ what: "On-call alert" });
      const user = context.user;
      if (!user || user.type !== "user")
        throw forbidden("Only people can acknowledge an on-call alert.");
      const answer = await paging.acknowledge({
        pageId: page.id,
        userId: user.id,
        via: input.via,
      });
      if (answer === "not-found") throw notFound({ what: "On-call alert" });
      return {
        status:
          answer === "done"
            ? ("acknowledged" as const)
            : answer === "already"
              ? ("already-acknowledged" as const)
              : ("closed" as const),
      };
    }),

    acknowledgeNotifiedPage: os.acknowledgeNotifiedPage.handler(
      async ({ input, context }) => {
        const user = context.user;
        const page = await pageStore.getPage({ id: input.pageId });
        // An unknown page and a page nobody paged you on look the same.
        if (!page || !user || user.type !== "user")
          throw forbidden("This on-call alert was not sent to you.");
        const notified = await pageStore.pageIdsNotifiedTo({
          userId: user.id,
          pageIds: [page.id],
        });
        const verdict = canAcknowledgeNotified({
          principalType: user.type,
          notifiedToCaller: notified.has(page.id),
        });
        if (verdict !== "allowed")
          throw forbidden("This on-call alert was not sent to you.");
        const answer = await paging.acknowledge({
          pageId: page.id,
          userId: user.id,
          via: input.via,
        });
        if (answer === "not-found") throw notFound({ what: "On-call alert" });
        return {
          status:
            answer === "done"
              ? ("acknowledged" as const)
              : answer === "already"
                ? ("already-acknowledged" as const)
                : ("closed" as const),
        };
      },
    ),

    resolvePage: os.resolvePage.handler(async ({ input }) => {
      const page = await pageStore.getPage({ id: input.pageId });
      if (!page || page.systemId !== input.systemId)
        throw notFound({ what: "On-call alert" });
      const answer = await paging.resolve({ pageId: page.id });
      if (answer === "not-found") throw notFound({ what: "On-call alert" });
      return {
        status:
          answer === "done"
            ? ("resolved" as const)
            : answer === "already"
              ? ("already-resolved" as const)
              : ("closed" as const),
      };
    }),

    // ========================================================================
    // Escalation policies
    // ========================================================================

    listPolicies: os.listPolicies.handler(async ({ context }) =>
      service.listPolicies({
        scope: readScopeSql({
          scope: readScopeOf({ context }),
          column: schema.escalationPolicies.id,
        }),
      }),
    ),

    getPolicy: os.getPolicy.handler(async ({ input }) => {
      const policy = await service.getPolicy({ id: input.id });
      if (!policy) return null;
      const people = await resolvePolicyPeople({
        policy,
        userNames: ({ ids }) => directory.userNames({ ids }),
      });
      return { ...policy, people };
    }),

    createPolicy: os.createPolicy.handler(async ({ input, context }) => {
      await assertPolicyTargets({ levels: input.levels, context });
      await assertProblemKinds({ requested: input.problemKindIds });
      const created = await service.createPolicy({
        input,
        onWritten: async ({ tx, result }) => {
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            event: "created",
            resourceType: oncallResourceTypes.policy,
            ids: [result.id],
            tx,
          });
        },
      });
      return {
        id: created.id,
        warnings: await warningsAfterSave({
          logger: context.logger,
          levels: input.levels,
          policyId: created.id,
        }),
      };
    }),

    updatePolicy: os.updatePolicy.handler(async ({ input, context }) => {
      if (input.levels)
        await assertPolicyTargets({ levels: input.levels, context });
      if (input.problemKindIds) {
        await assertProblemKinds({
          requested: input.problemKindIds,
          policyId: input.id,
        });
      }
      const updated = await service.updatePolicy({
        input,
        onWritten: async ({ tx, result }) => {
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            event: "updated",
            resourceType: oncallResourceTypes.policy,
            ids: [result.id],
            changedFields: changedFieldsOf({ input, fields: POLICY_FIELDS }),
            tx,
          });
        },
      });
      if (!updated) throw notFound({ what: "Escalation policy" });
      const stored = input.levels
        ? undefined
        : await service.getPolicy({ id: input.id });
      const levels = input.levels ?? stored?.levels ?? [];
      return {
        id: updated.id,
        warnings:
          levels.length > 0
            ? await warningsAfterSave({
                logger: context.logger,
                levels,
                policyId: input.id,
              })
            : [],
      };
    }),

    previewPolicyWarnings: os.previewPolicyWarnings.handler(async ({ input }) =>
      warningsOf({ levels: input.levels, policyId: input.policyId }),
    ),

    previewScheduleWarnings: os.previewScheduleWarnings.handler(({ input }) =>
      unreachableWarnings({
        userIds: input.userIds,
        usersWithoutAlertChannel,
        userNames: ({ ids }) => directory.userNames({ ids }),
      }),
    ),

    deletePolicy: os.deletePolicy.handler(async ({ input, context }) => {
      const success = await service.deletePolicy({
        id: input.id,
        onWritten: async ({ tx }) => {
          await emitResourceLifecycle({
            emitHook: context.emitHook,
            event: "deleted",
            resourceType: oncallResourceTypes.policy,
            ids: [input.id],
            tx,
          });
        },
      });
      return { success };
    }),
  });
}
