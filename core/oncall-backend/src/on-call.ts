import { extractErrorMessage } from "@checkstack/common";
import type { ProviderShift } from "@checkstack/oncall-backend-api";
import {
  type PolicyAlertFilter,
  buildEscalationChain,
  computeScheduleSegments,
  nextShifts,
  precedenceForGroup,
  precedenceForSystem,
  resolveAttachment,
  segmentsToShifts,
  shiftsAt,
  type AttachmentDefinition,
  type AttachmentTargetKind,
  type OnCallResult,
  type OnCallUser,
  type PolicyDefinition,
  type Schedule,
  type ScheduleOnCall,
  type Shift,
  type TargetRef,
  type UserShift,
} from "@checkstack/oncall-common";
import { chunked } from "./policy-warnings";
import type { ScheduleProviderRegistry } from "./providers";
import type { OncallService } from "./service";

/** How far ahead "next" looks for a change of who is on call. */
export const NEXT_HORIZON_MS = 30 * 86_400_000;

/** Escalation chains resolved side by side when many systems are asked about. */
const CHAINS_AT_ONCE = 10;

/** What resolution needs from outside the plugin (catalog and auth). */
export interface OnCallDirectory {
  /** Display names; an unknown user maps to null. */
  userNames(args: { ids: string[] }): Promise<Map<string, string | null>>;
  /** Ids of the groups a system belongs to. */
  groupIdsOfSystem(args: { systemId: string }): Promise<string[]>;
  /**
   * The team that owns each object, else an editor team (at most one per id).
   * Objects with no team are missing from the map.
   */
  ownerTeamIds(args: {
    kind: "system" | "group";
    ids: string[];
  }): Promise<Map<string, string>>;
  /** Member user ids per team. */
  teamMembers(args: { teamIds: string[] }): Promise<Map<string, string[]>>;
  /** Names of systems (missing ids are omitted). */
  systemNames(args: { ids: string[] }): Promise<Map<string, string>>;
  /** Member system ids of every group. */
  groupMembership(): Promise<Map<string, string[]>>;
  /** Ids of the systems any of these teams owns or edits. */
  systemIdsOfTeams(args: { teamIds: string[] }): Promise<string[]>;
  /** Display name of a system, group or team. */
  targetName(args: {
    kind: "system" | "group" | "team";
    id: string;
  }): Promise<string | null>;
}

/** Fetches shifts of an EXTERNAL schedule, through the shared platform cache. */
export type ExternalShiftsReader = (args: {
  schedule: Schedule;
  from: Date;
  to: Date;
  /** Reads the provider for the (possibly widened) window it is asked for. */
  load: (window: { from: Date; to: Date }) => Promise<ProviderShift[]>;
}) => Promise<ProviderShift[]>;

const EXTERNAL_PREFIX = "external:";

/** Stable key of a person inside one resolution: the user id, or the provider's. */
function personKey(shift: ProviderShift): string {
  return (
    shift.userRef.checkstackUserId ??
    `${EXTERNAL_PREFIX}${shift.userRef.externalId}`
  );
}

export interface ScheduleShifts {
  shifts: UserShift[];
  people: Map<string, OnCallUser>;
}

/** The schedule's provider plugin is not installed. */
export class ProviderMissingError extends Error {
  constructor(public readonly providerId: string) {
    super(`The schedule provider "${providerId}" is not installed`);
  }
}

/** Why one schedule could not be read, for an "unknown" answer. */
function unknownReasonOf({
  schedule,
  error,
}: {
  schedule: Schedule;
  error: unknown;
}): string {
  if (error instanceof ProviderMissingError) {
    return `Schedule "${schedule.name}": ${error.message}.`;
  }
  const detail = extractErrorMessage(error);
  return `Schedule "${schedule.name}" could not be read: ${detail}`.slice(
    0,
    300,
  );
}

const emptyResult = ({ at }: { at: Date }): OnCallResult => ({
  attached: false,
  source: null,
  schedule: null,
  policy: null,
  at,
  current: [],
  next: [],
  escalation: [],
  repeatCount: 0,
  unknownReason: null,
});

/**
 * Orchestrates who-is-on-call reads over durable state. Pure resolution lives
 * in `@checkstack/oncall-common`; this class only gathers inputs (schedules
 * through their provider, attachments, owners, names) and assembles the answer.
 * It keeps no state of its own, so every pod answers the same.
 */
export class OnCallResolver {
  constructor(
    private readonly deps: {
      service: OncallService;
      providers: ScheduleProviderRegistry;
      directory: OnCallDirectory;
      readExternal: ExternalShiftsReader;
    },
  ) {}

  /** Shifts of one schedule in `[from, to)`, whatever provider it lives in. */
  async shiftsOf({
    schedule,
    from,
    to,
  }: {
    schedule: Schedule;
    from: Date;
    to: Date;
  }): Promise<ScheduleShifts> {
    const provider = this.deps.providers.get(schedule.providerId);
    if (!provider) throw new ProviderMissingError(schedule.providerId);
    const builtin = provider.kind === "builtin";
    const load = (window: { from: Date; to: Date }) =>
      provider.listShifts({
        connectionId: builtin ? null : schedule.providerConfigRef,
        externalScheduleId: builtin
          ? schedule.id
          : (schedule.externalScheduleId ?? ""),
        from: window.from,
        to: window.to,
      });
    const provided = builtin
      ? await load({ from, to })
      : await this.deps.readExternal({ schedule, from, to, load });
    const people = new Map<string, OnCallUser>();
    const shifts: UserShift[] = [];
    for (const shift of provided) {
      const key = personKey(shift);
      if (!people.has(key)) {
        people.set(key, {
          userId: shift.userRef.checkstackUserId,
          name: shift.userRef.name,
        });
      }
      if (shift.end <= from || shift.start >= to) continue;
      shifts.push({ userId: key, start: shift.start, end: shift.end });
    }
    return { shifts, people };
  }

  /** Fill in the names of people the provider did not name. */
  async withNames({
    people,
  }: {
    people: Map<string, OnCallUser>;
  }): Promise<Map<string, OnCallUser>> {
    const missing = [...people.values()]
      .filter((p) => p.userId !== null && p.name === null)
      .map((p) => p.userId as string);
    if (missing.length === 0) return people;
    const names = await this.deps.directory.userNames({
      ids: [...new Set(missing)],
    });
    const out = new Map<string, OnCallUser>();
    for (const [key, person] of people) {
      out.set(key, {
        userId: person.userId,
        name:
          person.name ??
          (person.userId ? (names.get(person.userId) ?? null) : null),
      });
    }
    return out;
  }

  toShifts({
    shifts,
    people,
  }: {
    shifts: UserShift[];
    people: Map<string, OnCallUser>;
  }): Shift[] {
    return shifts.map((s) => ({
      user: people.get(s.userId) ?? { userId: null, name: null },
      start: s.start,
      end: s.end,
    }));
  }

  /**
   * Who is on call at `at` on each of these schedules. Native schedules are
   * read in one query; external ones go through the shared cache, and one that
   * cannot be read answers "unknown" without touching the others.
   */
  async currentForSchedules({
    scheduleIds,
    at,
  }: {
    scheduleIds: string[];
    at: Date;
  }): Promise<Record<string, ScheduleOnCall>> {
    const { service, providers } = this.deps;
    const schedules = await service.listSchedulesByIds({
      ids: [...new Set(scheduleIds)],
    });
    const to = new Date(at.getTime() + 60_000);
    const isNative = (s: Schedule) => providers.isBuiltin(s.providerId);
    const native = await service.loadNativeData({
      schedules: schedules.filter((s) => isNative(s)),
      from: at,
      to,
    });
    const answers = new Map<string, { keys: string[]; unknownReason: string | null }>();
    const people = new Map<string, OnCallUser>();
    await Promise.all(
      schedules.map(async (schedule) => {
        if (isNative(schedule)) {
          const data = native.get(schedule.id);
          const { final } = computeScheduleSegments({
            layers: data?.layers ?? [],
            overrides: data?.overrides ?? [],
            timeZone: schedule.timeZone,
            from: at,
            to,
          });
          const keys = shiftsAt({
            shifts: segmentsToShifts({ segments: final }),
            at,
          }).map((s) => s.userId);
          for (const id of keys) people.set(id, { userId: id, name: null });
          answers.set(schedule.id, { keys, unknownReason: null });
          return;
        }
        try {
          const read = await this.shiftsOf({ schedule, from: at, to });
          for (const [key, person] of read.people) people.set(key, person);
          answers.set(schedule.id, {
            keys: shiftsAt({ shifts: read.shifts, at }).map((s) => s.userId),
            unknownReason: null,
          });
        } catch (error) {
          answers.set(schedule.id, {
            keys: [],
            unknownReason: unknownReasonOf({ schedule, error }),
          });
        }
      }),
    );
    const named = await this.withNames({ people });
    return Object.fromEntries(
      [...answers].map(([id, { keys, unknownReason }]) => [
        id,
        {
          current: [...new Set(keys)].map(
            (key) => named.get(key) ?? { userId: null, name: null },
          ),
          unknownReason,
        },
      ]),
    );
  }

  // ===========================================================================
  // Targets
  // ===========================================================================

  async resolveForSystem({
    systemId,
    at,
  }: {
    systemId: string;
    at: Date;
  }): Promise<OnCallResult> {
    const [groupIds, owners] = await Promise.all([
      this.deps.directory.groupIdsOfSystem({ systemId }),
      this.deps.directory.ownerTeamIds({ kind: "system", ids: [systemId] }),
    ]);
    const ownerTeam = owners.get(systemId);
    return this.resolve({
      at,
      precedence: precedenceForSystem({
        systemId,
        groupIds,
        teamIds: ownerTeam ? [ownerTeam] : [],
      }),
    });
  }

  /** The attachment that answers for a system, with its schedule, if any. */
  async effectiveAttachmentForSystem({
    systemId,
  }: {
    systemId: string;
  }): Promise<{ attachmentId: string; schedule: Schedule } | null> {
    const [groupIds, owners] = await Promise.all([
      this.deps.directory.groupIdsOfSystem({ systemId }),
      this.deps.directory.ownerTeamIds({ kind: "system", ids: [systemId] }),
    ]);
    const ownerTeam = owners.get(systemId);
    const precedence = precedenceForSystem({
      systemId,
      groupIds,
      teamIds: ownerTeam ? [ownerTeam] : [],
    });
    const attachments = await this.deps.service.listAttachmentsForTargets({
      targets: precedence,
    });
    const found = resolveAttachment({ precedence, attachments });
    if (!found) return null;
    const schedule = await this.deps.service.getScheduleRow({
      id: found.attachment.scheduleId,
    });
    return schedule ? { attachmentId: found.attachment.id, schedule } : null;
  }

  /**
   * The attachment that answers for each of these systems (a system without one
   * is left out): the same rules as {@link resolveForSystem}, in a few reads for
   * all of them.
   */
  private async attachmentsFor({
    systemIds,
    attachments,
  }: {
    systemIds: string[];
    attachments: AttachmentDefinition[];
  }): Promise<Map<string, AttachmentDefinition>> {
    const { directory } = this.deps;
    const uses = (kind: AttachmentTargetKind) =>
      attachments.some((a) => a.targetKind === kind);
    const [membership, owners] = await Promise.all([
      uses("group")
        ? directory.groupMembership()
        : new Map<string, string[]>(),
      uses("team")
        ? directory.ownerTeamIds({ kind: "system", ids: systemIds })
        : new Map<string, string>(),
    ]);
    const groupsOf = new Map<string, string[]>();
    for (const [groupId, members] of membership) {
      for (const id of members)
        groupsOf.set(id, [...(groupsOf.get(id) ?? []), groupId]);
    }
    return new Map(
      systemIds.flatMap((systemId): Array<[string, AttachmentDefinition]> => {
        const team = owners.get(systemId);
        const precedence = precedenceForSystem({
          systemId,
          groupIds: groupsOf.get(systemId) ?? [],
          teamIds: team ? [team] : [],
        });
        const found = resolveAttachment({ precedence, attachments });
        return found ? [[systemId, found.attachment]] : [];
      }),
    );
  }

  /** The alert filter of each of these systems that has an escalation policy. */
  async policyFiltersFor({
    systemIds,
  }: {
    systemIds: string[];
  }): Promise<Map<string, PolicyAlertFilter>> {
    const attachments = await this.deps.service.listAllAttachments();
    if (systemIds.length === 0 || attachments.every((a) => !a.policyId))
      return new Map();
    const effective = await this.attachmentsFor({ systemIds, attachments });
    const filters = await this.deps.service.policyAlertFilters({
      ids: [
        ...new Set(
          systemIds.flatMap((id) => effective.get(id)?.policyId ?? []),
        ),
      ],
    });
    return new Map(
      systemIds.flatMap((systemId): Array<[string, PolicyAlertFilter]> => {
        const policyId = effective.get(systemId)?.policyId;
        const filter = policyId ? filters.get(policyId) : undefined;
        return filter ? [[systemId, filter]] : [];
      }),
    );
  }

  /**
   * The Checkstack users an alert of each of these systems reaches at `at`, on
   * any level. Systems that share a schedule and a policy are resolved once.
   */
  async peopleAlertedFor({
    systemIds,
    at,
  }: {
    systemIds: string[];
    at: Date;
  }): Promise<Map<string, string[]>> {
    const attachments = await this.deps.service.listAllAttachments();
    if (systemIds.length === 0 || attachments.length === 0) return new Map();
    const effective = await this.attachmentsFor({ systemIds, attachments });
    const sharing = Map.groupBy(
      effective,
      ([, { scheduleId, policyId }]) => `${scheduleId}:${policyId ?? ""}`,
    );
    const people = new Map<string, string[]>();
    const alertedBy = async (systems: Array<[string, AttachmentDefinition]>) => {
      const [first] = systems;
      if (!first) return;
      const [, { targetKind, targetId }] = first;
      const { escalation } = await this.resolve({
        at,
        precedence: [{ kind: targetKind, id: targetId }],
      });
      const userIds = [
        ...new Set(
          escalation.flatMap((level) =>
            level.users.flatMap(({ userId }) => userId ?? []),
          ),
        ),
      ];
      for (const [systemId] of systems) people.set(systemId, userIds);
    };
    for (const batch of chunked({
      items: [...sharing.values()],
      size: CHAINS_AT_ONCE,
    })) {
      await Promise.all(batch.map((systems) => alertedBy(systems)));
    }
    return people;
  }

  async resolveForGroup({
    groupId,
    at,
  }: {
    groupId: string;
    at: Date;
  }): Promise<OnCallResult> {
    const owners = await this.deps.directory.ownerTeamIds({
      kind: "group",
      ids: [groupId],
    });
    const ownerTeam = owners.get(groupId);
    return this.resolve({
      at,
      precedence: precedenceForGroup({
        groupId,
        teamIds: ownerTeam ? [ownerTeam] : [],
      }),
    });
  }

  async resolveForTeam({
    teamId,
    at,
  }: {
    teamId: string;
    at: Date;
  }): Promise<OnCallResult> {
    return this.resolve({ at, precedence: [{ kind: "team", id: teamId }] });
  }

  /** The answer for the first attachment along `precedence`. */
  async resolve({
    precedence,
    at,
  }: {
    precedence: TargetRef[];
    at: Date;
  }): Promise<OnCallResult> {
    const { service, directory } = this.deps;
    const attachments = await service.listAttachmentsForTargets({
      targets: precedence,
    });
    const found = resolveAttachment({ precedence, attachments });
    if (!found) return emptyResult({ at });
    const schedule = await service.getScheduleRow({
      id: found.attachment.scheduleId,
    });
    if (!schedule) return emptyResult({ at });
    const policy = found.attachment.policyId
      ? await service.getPolicyDefinition({ id: found.attachment.policyId })
      : undefined;

    // A schedule that cannot be read answers "unknown" with the reason: the
    // rest of the chain (users, teams, other schedules) still resolves, and
    // nothing here may fail the whole system view.
    const unreadable = new Map<string, string>();
    let own: ScheduleShifts = { shifts: [], people: new Map() };
    try {
      own = await this.shiftsOf({
        schedule,
        from: at,
        to: new Date(at.getTime() + NEXT_HORIZON_MS),
      });
    } catch (error) {
      unreadable.set(schedule.id, unknownReasonOf({ schedule, error }));
    }
    const people = new Map(own.people);

    const { onCallBySchedule, membersByTeam } = await this.gatherChainInputs({
      at,
      policy,
      primary: { schedule, shifts: own.shifts },
      people,
      unreadable,
    });
    const chain = buildEscalationChain({
      policy: policy ?? null,
      fallbackScheduleId: schedule.id,
      onCallBySchedule,
      membersByTeam,
    });
    // Names of everyone the chain reaches (user and team targets are plain
    // Checkstack users the provider never described).
    for (const level of chain.levels) {
      for (const id of level.userIds) {
        if (!people.has(id)) {
          people.set(id, {
            userId: id.startsWith(EXTERNAL_PREFIX) ? null : id,
            name: null,
          });
        }
      }
    }
    const named = await this.withNames({ people });
    const sourceName = await directory.targetName(found.via);

    return {
      attached: true,
      source: { kind: found.via.kind, id: found.via.id, name: sourceName },
      schedule: { id: schedule.id, name: schedule.name },
      policy: policy
        ? {
            id: policy.id,
            name: policy.name,
            minSeverity: policy.minSeverity,
            problemKindIds: policy.problemKindIds,
          }
        : null,
      at,
      current: this.toShifts({
        shifts: shiftsAt({ shifts: own.shifts, at }),
        people: named,
      }),
      next: this.toShifts({
        shifts: nextShifts({ shifts: own.shifts, at }),
        people: named,
      }),
      escalation: chain.levels.map((level) => ({
        position: level.position,
        timeoutMinutes: level.timeoutMinutes,
        callFlowId: level.callFlowId,
        users: level.userIds.map(
          (id) => named.get(id) ?? { userId: null, name: null },
        ),
        unknownReason:
          level.targets
            .filter((target) => target.kind === "schedule")
            .map((target) => unreadable.get(target.id))
            .find((reason) => reason !== undefined) ?? null,
      })),
      repeatCount: chain.repeatCount,
      unknownReason:
        unreadable.size > 0
          ? [...unreadable.values()].join(" ").slice(0, 300)
          : null,
    };
  }

  private async gatherChainInputs({
    at,
    policy,
    primary,
    people,
    unreadable,
  }: {
    at: Date;
    policy: PolicyDefinition | undefined;
    primary: { schedule: Schedule; shifts: UserShift[] };
    people: Map<string, OnCallUser>;
    /** Collects, per schedule of the chain, why it could not be read. */
    unreadable: Map<string, string>;
  }): Promise<{
    onCallBySchedule: Map<string, string[]>;
    membersByTeam: Map<string, string[]>;
  }> {
    const onCallBySchedule = new Map<string, string[]>([
      [
        primary.schedule.id,
        shiftsAt({ shifts: primary.shifts, at }).map((s) => s.userId),
      ],
    ]);
    const targets = policy?.levels.flatMap((l) => l.targets) ?? [];
    const otherScheduleIds = [
      ...new Set(
        targets
          .filter((t) => t.kind === "schedule" && t.id !== primary.schedule.id)
          .map((t) => t.id),
      ),
    ];
    const teamIds = [
      ...new Set(targets.filter((t) => t.kind === "team").map((t) => t.id)),
    ];
    const [others, membersByTeam] = await Promise.all([
      this.deps.service.listSchedulesByIds({ ids: otherScheduleIds }),
      teamIds.length > 0
        ? this.deps.directory.teamMembers({ teamIds })
        : Promise.resolve(new Map<string, string[]>()),
    ]);
    await Promise.all(
      others.map(async (schedule) => {
        try {
          const resolved = await this.shiftsOf({
            schedule,
            from: at,
            to: new Date(at.getTime() + 60_000),
          });
          onCallBySchedule.set(
            schedule.id,
            shiftsAt({ shifts: resolved.shifts, at }).map((s) => s.userId),
          );
          for (const [key, person] of resolved.people) people.set(key, person);
        } catch (error) {
          unreadable.set(schedule.id, unknownReasonOf({ schedule, error }));
          onCallBySchedule.set(schedule.id, []);
        }
      }),
    );
    return { onCallBySchedule, membersByTeam };
  }
}
