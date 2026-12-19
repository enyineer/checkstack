import type { TriageTask } from "@checkstack/triage-common";
import type { StoredAck, StoredSnooze } from "./aggregate";

/** Source id of triage's own follow-up tasks. */
export const FOLLOW_UP_SOURCE_ID = "triage.follow-ups";

/** The one task kind triage reports itself. */
export const FOLLOW_UP_TASK_KIND = {
  id: "triage.follow-up",
  label: "Your follow-up",
  actionLabel: "Open system",
  rank: 0,
} as const;

/**
 * Pure: the signed-in user's "Your follow-ups" - systems they acknowledged
 * (shared) or snoozed (personal, still in the future) that are still on
 * Home, restricted to the systems in scope (`null` = any). One task per
 * system, however many ways the user said they are on it. Snoozed systems sort
 * by when they come back, acknowledged ones after, by system name.
 */
export function deriveFollowUpTasks({
  userId,
  acks,
  snoozes,
  systemIds,
  describe,
  now,
}: {
  userId: string;
  acks: ReadonlyMap<string, StoredAck>;
  snoozes: ReadonlyMap<string, StoredSnooze>;
  systemIds: ReadonlySet<string> | null;
  /** Name and link of a system; systems the directory does not know are left out. */
  describe: (
    systemId: string,
  ) => { name: string; href: string | null } | undefined;
  now: Date;
}): TriageTask[] {
  const ids = new Set<string>();
  for (const [systemId, ack] of acks) {
    if (ack.byUserId === userId) ids.add(systemId);
  }
  for (const [systemId, snooze] of snoozes) {
    if (Date.parse(snooze.until) > now.getTime()) ids.add(systemId);
  }
  const tasks: TriageTask[] = [];
  for (const systemId of ids) {
    if (systemIds && !systemIds.has(systemId)) continue;
    const system = describe(systemId);
    if (!system) continue;
    const ack = acks.get(systemId);
    const snooze = snoozes.get(systemId);
    const acknowledged = ack?.byUserId === userId;
    const snoozed = !!snooze && Date.parse(snooze.until) > now.getTime();
    const detail =
      acknowledged && snoozed
        ? "You acknowledged and snoozed it"
        : acknowledged
          ? ack?.note
            ? `You acknowledged it: ${ack.note}`
            : "You acknowledged it"
          : "You snoozed it";
    const task: TriageTask = {
      id: `${FOLLOW_UP_SOURCE_ID}:follow-up:${systemId}`,
      sourceId: FOLLOW_UP_SOURCE_ID,
      kind: FOLLOW_UP_TASK_KIND.id,
      kindLabel: FOLLOW_UP_TASK_KIND.label,
      actionLabel: FOLLOW_UP_TASK_KIND.actionLabel,
      rank: FOLLOW_UP_TASK_KIND.rank,
      title: `Follow up on ${system.name}`,
      detail,
      systemId,
    };
    if (snoozed && snooze) task.dueAt = snooze.until;
    if (system.href) task.href = system.href;
    tasks.push(task);
  }
  return tasks.toSorted(
    (a, b) =>
      (a.dueAt ?? "￿").localeCompare(b.dueAt ?? "￿") ||
      a.title.localeCompare(b.title),
  );
}
