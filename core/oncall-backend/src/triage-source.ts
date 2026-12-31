import { resolveRoute, unknownName } from "@checkstack/common";
import {
  catalogAccess,
  catalogRoutes,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import {
  filterAccessibleIds,
  type SystemAccessResolver,
  type TriageTaskDraft,
  type TriageTaskSource,
} from "@checkstack/triage-backend-api";
import {
  precedenceForSystem,
  resolveAttachment,
  type AttachmentDefinition,
} from "@checkstack/oncall-common";
import type { OnCallDirectory, OnCallResolver } from "./on-call";
import type { OncallService } from "./service";

/** Source id of the on-call "My tasks" source. */
export const ONCALL_TASK_SOURCE_ID = "oncall.tasks";

/** The "My tasks" kind of a system the user is on call for. */
export const ON_CALL_TASK_KIND = {
  id: "oncall.on-call",
  label: "Your on-call",
  actionLabel: "View system",
  rank: 3,
} as const;

/** A system the signed-in user is on call for right now. */
export interface OnCallAssignment {
  systemId: string;
  scheduleId: string;
}

/**
 * Pure: the systems an attachment set could put the user on call for, given
 * the schedules the user is on call on right now. A superset: whether the
 * attachment is the EFFECTIVE one for a system is decided by
 * {@link keepEffectiveAssignments} once owners are known.
 */
export function candidateSystemIds({
  onCallScheduleIds,
  attachments,
  groupMembers,
  teamSystemIds,
}: {
  onCallScheduleIds: ReadonlySet<string>;
  attachments: readonly AttachmentDefinition[];
  groupMembers: ReadonlyMap<string, readonly string[]>;
  /** Systems owned by the teams that carry an attachment of an on-call schedule. */
  teamSystemIds: readonly string[];
}): string[] {
  const out = new Set<string>();
  let anyTeam = false;
  for (const a of attachments) {
    if (!onCallScheduleIds.has(a.scheduleId)) continue;
    if (a.targetKind === "system") out.add(a.targetId);
    else if (a.targetKind === "group") {
      for (const id of groupMembers.get(a.targetId) ?? []) out.add(id);
    } else anyTeam = true;
  }
  if (anyTeam) for (const id of teamSystemIds) out.add(id);
  return [...out];
}

/**
 * Pure: of the candidate systems, the ones whose EFFECTIVE attachment (system,
 * then groups, then owning team) is on a schedule the user is on call on.
 */
export function keepEffectiveAssignments({
  candidates,
  onCallScheduleIds,
  attachments,
  groupMembers,
  ownerTeamBySystem,
}: {
  candidates: readonly string[];
  onCallScheduleIds: ReadonlySet<string>;
  attachments: readonly AttachmentDefinition[];
  groupMembers: ReadonlyMap<string, readonly string[]>;
  ownerTeamBySystem: ReadonlyMap<string, string>;
}): OnCallAssignment[] {
  const groupsOf = new Map<string, string[]>();
  for (const [groupId, systemIds] of groupMembers) {
    for (const systemId of systemIds) {
      const list = groupsOf.get(systemId) ?? [];
      list.push(groupId);
      groupsOf.set(systemId, list);
    }
  }
  const out: OnCallAssignment[] = [];
  for (const systemId of candidates) {
    const owner = ownerTeamBySystem.get(systemId);
    const resolved = resolveAttachment({
      precedence: precedenceForSystem({
        systemId,
        groupIds: groupsOf.get(systemId) ?? [],
        teamIds: owner ? [owner] : [],
      }),
      attachments,
    });
    if (resolved && onCallScheduleIds.has(resolved.attachment.scheduleId)) {
      out.push({ systemId, scheduleId: resolved.attachment.scheduleId });
    }
  }
  return out;
}

/** Pure: one `on_call` task per assignment, sorted by system name. */
export function onCallTasks({
  assignments,
  systemNames,
  scheduleNames,
}: {
  assignments: readonly OnCallAssignment[];
  systemNames: ReadonlyMap<string, string>;
  scheduleNames: ReadonlyMap<string, string>;
}): TriageTaskDraft[] {
  return assignments
    .map((a) => ({
      a,
      name: systemNames.get(a.systemId) ?? unknownName({ thing: "system" }),
    }))
    .toSorted((x, y) => x.name.localeCompare(y.name))
    .map(({ a, name }) => ({
      localId: `on-call:${a.systemId}`,
      kind: ON_CALL_TASK_KIND.id,
      title: `You are on call for ${name}`,
      detail: scheduleNames.get(a.scheduleId) ?? "On-call",
      systemId: a.systemId,
      href: resolveRoute(catalogRoutes.routes.systemDetail, {
        systemId: a.systemId,
      }),
    }));
}

/**
 * "My tasks" source: the systems the signed-in user is on call for right now,
 * resolved from schedules and attachments (not from a contact label). Only
 * user principals can be on call. The systems must also be readable by the
 * user (global rule or team grant).
 *
 * Cost: one read of the attachments and of the groups, plus resolution of the
 * schedules the user takes part in (native ones found by an indexed lookup on
 * their participant rows, external ones through the shared cache).
 */
export function createOnCallTaskSource({
  service,
  resolver,
  directory,
  accessResolver,
  isBuiltinProvider,
  now = () => new Date(),
}: {
  service: OncallService;
  resolver: OnCallResolver;
  directory: OnCallDirectory;
  accessResolver: SystemAccessResolver;
  /** True for the schedule source Checkstack runs itself (its participants are indexed). */
  isBuiltinProvider: (providerId: string) => boolean;
  now?: () => Date;
}): TriageTaskSource {
  return {
    id: ONCALL_TASK_SOURCE_ID,
    label: "On-call",
    kinds: [ON_CALL_TASK_KIND],
    readForPrincipal: async ({ principal, systemIds }) => {
      if (principal.type !== "user") return { accessible: true, tasks: [] };
      const at = now();
      const attachments = await service.listAllAttachments();
      if (attachments.length === 0) return { accessible: true, tasks: [] };

      const scheduleIds = [...new Set(attachments.map((a) => a.scheduleId))];
      const schedules = await service.listSchedulesByIds({ ids: scheduleIds });
      const mine = new Set(
        await service.listNativeScheduleIdsOfUser({
          userId: principal.id,
          since: at,
        }),
      );
      // A native schedule the user takes part in, or any external schedule.
      const relevant = schedules.filter(
        (s) => !isBuiltinProvider(s.providerId) || mine.has(s.id),
      );
      const onCallScheduleIds = new Set<string>();
      await Promise.all(
        relevant.map(async (schedule) => {
          // A schedule that cannot be read (provider missing or down) leaves
          // the user's other tasks intact.
          const { shifts } = await resolver
            .shiftsOf({
              schedule,
              from: at,
              to: new Date(at.getTime() + 60_000),
            })
            .catch(() => ({ shifts: [] }));
          if (
            shifts.some(
              (s) => s.userId === principal.id && s.start <= at && at < s.end,
            )
          ) {
            onCallScheduleIds.add(schedule.id);
          }
        }),
      );
      if (onCallScheduleIds.size === 0) return { accessible: true, tasks: [] };

      const groupMembers = await directory.groupMembership();
      const teamIds = attachments
        .filter(
          (a) => a.targetKind === "team" && onCallScheduleIds.has(a.scheduleId),
        )
        .map((a) => a.targetId);
      const teamSystemIds = await directory.systemIdsOfTeams({ teamIds });
      const candidates = candidateSystemIds({
        onCallScheduleIds,
        attachments,
        groupMembers,
        teamSystemIds,
      });
      if (candidates.length === 0) return { accessible: true, tasks: [] };
      const ownerTeamBySystem = await directory.ownerTeamIds({
        kind: "system",
        ids: candidates,
      });
      const assignments = keepEffectiveAssignments({
        candidates,
        onCallScheduleIds,
        attachments,
        groupMembers,
        ownerTeamBySystem,
      }).filter((a) => !systemIds || systemIds.includes(a.systemId));
      if (assignments.length === 0) return { accessible: true, tasks: [] };

      const { accessible, ids } = await filterAccessibleIds({
        principal,
        accessRule: catalogAccess.system.read,
        resourceType: catalogResourceTypes.system,
        ids: assignments.map((a) => a.systemId),
        resolver: accessResolver,
      });
      const allowed = new Set(ids);
      const visible = assignments.filter((a) => allowed.has(a.systemId));
      const systemNames = await directory.systemNames({
        ids: visible.map((a) => a.systemId),
      });
      return {
        accessible,
        tasks: onCallTasks({
          assignments: visible,
          systemNames,
          scheduleNames: new Map(schedules.map((s) => [s.id, s.name])),
        }),
      };
    },
  };
}
