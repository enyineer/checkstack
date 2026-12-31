import { unknownName } from "@checkstack/common";
import type { Hook } from "@checkstack/common";
import { onCallChangedHook, shiftsAt } from "@checkstack/oncall-common";
import type { OnCallDirectory, OnCallResolver } from "./on-call";
import type { PageStore } from "./page-store";
import type { OncallService, OncallTransaction } from "./service";

/** At most this many systems ride one "on-call changed" event. */
export const MAX_SYSTEMS_PER_CHANGE = 200;

/** Stable fingerprint of who is on call: the sorted, de-duplicated people. */
export function onCallFingerprint({
  userKeys,
}: {
  userKeys: readonly string[];
}): string {
  return [...new Set(userKeys)].toSorted().join("|");
}

/**
 * Detects "who is on call" changes per attached schedule: at a handoff, after
 * an override or after a schedule edit. The baseline is a table row compared
 * and swapped atomically, so with N pods checking at once exactly one emits a
 * given change, in the same transaction.
 */
export class OnCallChangeDetector {
  constructor(
    private readonly deps: {
      service: OncallService;
      resolver: OnCallResolver;
      directory: OnCallDirectory;
      store: PageStore;
      emit: <T>(hook: Hook<T>, payload: T, tx: OncallTransaction) => Promise<void>;
      now?: () => Date;
    },
  ) {}

  /** Check one schedule (or all attached ones). Returns the schedules that changed. */
  async detect({ scheduleIds }: { scheduleIds?: string[] } = {}): Promise<
    string[]
  > {
    const { service } = this.deps;
    const attachments = await service.listAllAttachments();
    const attached = new Set(attachments.map((a) => a.scheduleId));
    // A full pass also forgets baselines of schedules nobody is attached to.
    if (!scheduleIds) {
      await this.deps.store.pruneOnCallState({
        keepScheduleIds: [...attached],
      });
    }
    const wanted = scheduleIds
      ? scheduleIds.filter((id) => attached.has(id))
      : [...attached];
    if (wanted.length === 0) return [];
    const schedules = await service.listSchedulesByIds({ ids: wanted });
    const changed: string[] = [];
    for (const schedule of schedules) {
      if (await this.detectOne({ schedule, attachments }))
        changed.push(schedule.id);
    }
    return changed;
  }

  private async detectOne({
    schedule,
    attachments,
  }: {
    schedule: Awaited<ReturnType<OncallService["listSchedulesByIds"]>>[number];
    attachments: Awaited<ReturnType<OncallService["listAllAttachments"]>>;
  }): Promise<boolean> {
    const { resolver, store, directory } = this.deps;
    const at = this.deps.now?.() ?? new Date();
    let shifts;
    try {
      shifts = await resolver.shiftsOf({
        schedule,
        from: at,
        to: new Date(at.getTime() + 60_000),
      });
    } catch {
      // Unreadable now (provider missing or down): no baseline change.
      return false;
    }
    const current = shiftsAt({ shifts: shifts.shifts, at });
    const userKeys = current.map((s) => s.userId);
    const fingerprint = onCallFingerprint({ userKeys });
    const previous = await store.getOnCallState({ scheduleId: schedule.id });
    const currentIds = [...new Set(userKeys)];
    const advance = {
      scheduleId: schedule.id,
      fingerprint,
      userIds: currentIds,
      previous,
    };
    if (!previous || previous.fingerprint === fingerprint) {
      await store.advanceOnCallState(advance);
      return false;
    }

    const names = await directory.userNames({
      ids: [...new Set([...previous.userIds, ...currentIds])].filter(
        (id) => !id.startsWith("external:"),
      ),
    });
    const nameOf = (id: string): string =>
      shifts.people.get(id)?.name ?? names.get(id) ?? unknownName({ thing: "user" });
    const systemIds = await this.systemsOf({
      scheduleId: schedule.id,
      attachments,
    });
    const outcome = await store.advanceOnCallState({
      ...advance,
      onChanged: ({ tx }) =>
        this.deps.emit(
          onCallChangedHook,
          {
            scheduleId: schedule.id,
            scheduleName: schedule.name,
            previousUserIds: previous.userIds,
            currentUserIds: currentIds,
            previousNames: previous.userIds.map((id) => names.get(id) ?? unknownName({ thing: "user" })),
            currentNames: currentIds.map((id) => nameOf(id)),
            systemIds,
            at: at.toISOString(),
          },
          tx,
        ),
    });
    return outcome === "changed";
  }

  /** Systems the schedule is attached to, directly or through a group or team. */
  private async systemsOf({
    scheduleId,
    attachments,
  }: {
    scheduleId: string;
    attachments: Awaited<ReturnType<OncallService["listAllAttachments"]>>;
  }): Promise<string[]> {
    const mine = attachments.filter((a) => a.scheduleId === scheduleId);
    const out = new Set<string>();
    const groupIds = mine
      .filter((a) => a.targetKind === "group")
      .map((a) => a.targetId);
    const teamIds = mine
      .filter((a) => a.targetKind === "team")
      .map((a) => a.targetId);
    for (const a of mine) if (a.targetKind === "system") out.add(a.targetId);
    if (groupIds.length > 0) {
      const membership = await this.deps.directory.groupMembership();
      for (const id of groupIds)
        for (const s of membership.get(id) ?? []) out.add(s);
    }
    if (teamIds.length > 0) {
      for (const s of await this.deps.directory.systemIdsOfTeams({ teamIds }))
        out.add(s);
    }
    return [...out].slice(0, MAX_SYSTEMS_PER_CHANGE);
  }
}
