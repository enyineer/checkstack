import { countLabel } from "@checkstack/common";
import type {
  OnCallResult,
  OnCallUser,
  ScheduleOnCall,
  Shift,
} from "@checkstack/oncall-common";

const nameOf = (user: OnCallUser): string =>
  user.name ?? user.userId ?? "someone";

/** "Alice", "Alice and Bob", "Alice, Bob and 3 others": short enough for a title. */
export function nameList({ names }: { names: readonly string[] }): string {
  const unique = [...new Set(names)];
  if (unique.length <= 1) return unique[0] ?? "";
  if (unique.length > 3) {
    return `${unique.slice(0, 2).join(", ")} and ${countLabel({ count: unique.length - 2, singular: "other" })}`;
  }
  return `${unique.slice(0, -1).join(", ")} and ${unique.at(-1)}`;
}

export interface AlertStep {
  /** One based, as people count. */
  step: number;
  /** Minutes after the alert opened until this step is reached. */
  afterMinutes: number;
  names: string[];
}

export interface AlertPlan {
  /** The steps that alert somebody, in order. The first one happens at once. */
  steps: AlertStep[];
  /** Steps that alert nobody right now: they are skipped without waiting. */
  skipped: Array<{ step: number; reason: string }>;
}

/**
 * Who is alerted when, if nobody answers. The times count from the start and
 * follow the escalation itself: a step waits its own minutes before the next
 * one, and a step that alerts nobody is skipped without waiting.
 */
export function alertPlan({
  escalation,
}: {
  escalation: OnCallResult["escalation"];
}): AlertPlan {
  const plan: AlertPlan = { steps: [], skipped: [] };
  let afterMinutes = 0;
  for (const [index, level] of escalation.entries()) {
    const step = index + 1;
    // Somebody of another tool without a Checkstack user cannot be alerted.
    const reachable = level.users.filter((user) => user.userId !== null);
    if (reachable.length === 0) {
      plan.skipped.push({
        step,
        reason:
          level.users.length === 0
            ? "nobody is on call"
            : `${nameList({ names: level.users.map((user) => nameOf(user)) })} has no Checkstack user`,
      });
      continue;
    }
    plan.steps.push({
      step,
      afterMinutes,
      names: [...new Set(reachable.map((user) => nameOf(user)))],
    });
    afterMinutes += level.timeoutMinutes;
  }
  return plan;
}

/** "5 min", "1 h", "1 h 30 min". */
export function minutesText({ minutes }: { minutes: number }): string {
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest > 0 ? ` ${rest} min` : ""}`;
}

const verb = (people: readonly string[]) => (people.length === 1 ? "is" : "are");

/**
 * "Bo is next", "Ada is alerted again" or, when only some of them were alerted
 * before, "Ada is alerted again, together with Bo and Cy".
 */
function whoIsNext({
  first,
  second,
}: {
  first: readonly string[];
  second: readonly string[];
}): string {
  const names = [...new Set(second)];
  const again = names.filter((name) => first.includes(name));
  const fresh = names.filter((name) => !first.includes(name));
  if (again.length === 0) return `${nameList({ names: fresh })} ${verb(fresh)} next`;
  const repeated = `${nameList({ names: again })} ${verb(again)} alerted again`;
  return fresh.length === 0 ? repeated : `${repeated}, together with ${nameList({ names: fresh })}`;
}

/** The question before the people on call are alerted: who, for what, and who is next. */
export function alertQuestion({
  plan,
  systemName,
}: {
  plan: AlertPlan;
  systemName: string | undefined;
}): { title: string; next: string } | null {
  const [first, second] = plan.steps;
  if (!first) return null;
  const wait = second
    ? minutesText({ minutes: second.afterMinutes }).replace(
        /^(\d+) min$/,
        (_, count: string) => `${count} ${count === "1" ? "minute" : "minutes"}`,
      )
    : "";
  return {
    title: `Alert ${nameList({ names: first.names })}${systemName ? ` for ${systemName}` : ""}?`,
    next: second
      ? `If nobody answers in ${wait}, ${whoIsNext({ first: first.names, second: second.names })}.`
      : "Nobody else is alerted if they do not answer.",
  };
}

/** "Alice", "Alice and Bob", "Alice, Bob and Carol"; unnamed people count as "someone". */
export function joinNames({ shifts }: { shifts: readonly Shift[] }): string {
  const names = [...new Set(shifts.map((s) => nameOf(s.user)))];
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** Who is on call on a schedule right now, as a list shows it. */
export function onCallNowText({
  answer,
}: {
  /** Missing when the schedule is gone or may not be read. */
  answer: ScheduleOnCall | undefined;
}): { text: string; tone: "person" | "gap" | "unknown"; detail?: string } {
  if (!answer) return { text: "Unknown", tone: "unknown" };
  if (answer.unknownReason) {
    return { text: "Unknown", tone: "unknown", detail: answer.unknownReason };
  }
  if (answer.current.length === 0) return { text: "Nobody", tone: "gap" };
  return {
    text: nameList({ names: answer.current.map((user) => nameOf(user)) }),
    tone: "person",
  };
}

export type OnCallTone = "on-call" | "gap" | "unattached";

export interface OnCallSummary {
  tone: OnCallTone;
  /** The headline: who is on call, or why nobody is. */
  headline: string;
  /** "From Mon 9:00" etc. is left to the view; this is the next person. */
  next: { names: string; start: Date } | null;
  /** "Inherited from the group Payments" or null when the target's own. */
  inheritedFrom: string | null;
  /**
   * Who is alerted if nobody answers, with the time since the start: "5 min
   * later: Carol". Starts with "At once: ..." when the first step alerts
   * somebody else than the people on call.
   */
  followUps: string[];
  /** `followUps` starts with the first step: "If nobody answers" would be wrong above it. */
  namesFirstStep: boolean;
}

const KIND_WORD = { system: "system", group: "group", team: "team" } as const;

/**
 * Pure: what a card says about an on-call answer. `targetKind` is what the
 * card was opened for, so it can say "inherited from the group X" when the
 * answer came from somewhere else.
 */
export function summarizeOnCall({
  result,
  targetKind,
}: {
  result: OnCallResult;
  targetKind: "system" | "group" | "team";
}): OnCallSummary {
  if (!result.attached) {
    return {
      tone: "unattached",
      headline: "Nobody is set up to be on call",
      next: null,
      inheritedFrom: null,
      followUps: [],
      namesFirstStep: false,
    };
  }
  const current = joinNames({ shifts: result.current });
  const nextStart = result.next[0]?.start;
  const source = result.source;
  const inherited =
    source && source.kind !== targetKind
      ? `Inherited from the ${KIND_WORD[source.kind]} ${source.name ?? "(unnamed)"}`
      : null;
  const { steps, skipped } = alertPlan({ escalation: result.escalation });
  const onCallNow = new Set(result.current.map((shift) => nameOf(shift.user)));
  const [first] = steps;
  const firstIsOnCall =
    first !== undefined &&
    first.names.length === onCallNow.size &&
    first.names.every((name) => onCallNow.has(name));
  const followUps = [
    ...(firstIsOnCall ? steps.slice(1) : steps).map(
      ({ afterMinutes, names }) =>
        `${afterMinutes === 0 ? "At once" : `${minutesText({ minutes: afterMinutes })} later`}: ${nameList({ names })}`,
    ),
    // With a single step the headline already says that nobody is on call.
    ...(result.escalation.length > 1
      ? skipped.map(({ step, reason }) => `Step ${step} is skipped: ${reason}`)
      : []),
  ];
  return {
    tone: result.current.length > 0 ? "on-call" : "gap",
    headline:
      result.current.length > 0
        ? current
        : "Nobody right now, the schedule has a gap",
    next:
      nextStart && result.next.length > 0
        ? { names: joinNames({ shifts: result.next }), start: nextStart }
        : null,
    inheritedFrom: inherited,
    followUps,
    namesFirstStep: first !== undefined && !firstIsOnCall,
  };
}

/**
 * The fixed-size chunk of `ids` that contains `id` (chunks are consecutive
 * runs of `size`). Every row of a long table asks for its own chunk, so rows
 * of one chunk share a request and no row is silently dropped past the cap.
 * An id that is not in the list gets a chunk of just itself.
 */
export function chunkContaining({
  ids,
  id,
  size,
}: {
  ids: readonly string[];
  id: string;
  size: number;
}): string[] {
  const index = ids.indexOf(id);
  if (index === -1) return [id];
  const start = Math.floor(index / size) * size;
  return ids.slice(start, start + size);
}
