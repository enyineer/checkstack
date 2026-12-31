/**
 * Who is on call: pure resolution. No I/O and no clock, every function takes
 * `at` / `from` / `to`, so a read gives the same answer on every pod and the
 * frontend can preview an unsaved schedule with the exact same code.
 *
 * Model:
 * - a LAYER is a rotation of participants (or all of them at once), optionally
 *   limited to weekly windows ("restrictions"),
 * - layers are ordered by priority (position 0 wins wherever it has coverage),
 * - OVERRIDES win over every layer; of two overlapping overrides the newer wins.
 */
import {
  addCalendarDays,
  hmToMinutes,
  isoWeekday,
  parseLocalDate,
  zonedParts,
  zonedTimeToUtc,
} from "./time";

// =============================================================================
// Types
// =============================================================================

export interface RestrictionDefinition {
  days: number[];
  start: string;
  end: string;
}

export interface LayerDefinition {
  id: string;
  name: string;
  /** 0 is the highest priority. */
  position: number;
  startDate: string;
  handoffTime: string;
  rotationLength: number;
  rotationUnit: "hours" | "days" | "weeks";
  simultaneous: boolean;
  participants: string[];
  restrictions: RestrictionDefinition[];
}

export interface OverrideDefinition {
  id: string;
  userId: string;
  start: Date;
  end: Date;
  createdAt: Date;
}

/** A stretch of time covered by one or more people at once (never empty). */
export interface Segment {
  start: Date;
  end: Date;
  userIds: string[];
}

export interface UserShift {
  userId: string;
  start: Date;
  end: Date;
}

export interface Interval {
  start: Date;
  end: Date;
}

const HOUR_MS = 3_600_000;

/** Upper bound on the shifts one layer yields in one window (a 62 day window of hourly shifts is 1488). */
const MAX_SHIFTS_PER_LAYER = 20_000;

/** The later of two instants (`Math.max` is for numbers, not Dates). */
function laterOf(a: Date, b: Date): Date {
  return a.getTime() >= b.getTime() ? a : b;
}

/** The earlier of two instants. */
function earlierOf(a: Date, b: Date): Date {
  return a.getTime() <= b.getTime() ? a : b;
}
const DAY_MS = 86_400_000;
const DAY_MINUTES = 1440;

// =============================================================================
// Intervals
// =============================================================================

/** Sorted, non-overlapping union of intervals. */
export function mergeIntervals({
  intervals,
}: {
  intervals: Interval[];
}): Interval[] {
  const sorted = intervals
    .filter((i) => i.end > i.start)
    .toSorted((a, b) => a.start.getTime() - b.start.getTime());
  const out: Interval[] = [];
  for (const interval of sorted) {
    const last = out.at(-1);
    if (last && interval.start <= last.end) {
      if (interval.end > last.end) last.end = interval.end;
    } else {
      out.push({ start: interval.start, end: interval.end });
    }
  }
  return out;
}

/**
 * The weekly windows of `restrictions` inside `[from, to)` as UTC intervals,
 * evaluated on the local calendar of `timeZone`.
 */
export function restrictionWindows({
  restrictions,
  timeZone,
  from,
  to,
}: {
  restrictions: RestrictionDefinition[];
  timeZone: string;
  from: Date;
  to: Date;
}): Interval[] {
  const first = zonedParts({ at: from, timeZone });
  const days = Math.ceil((to.getTime() - from.getTime()) / DAY_MS) + 3;
  const out: Interval[] = [];
  // Start one day early: a window that starts yesterday may run into `from`.
  for (let offset = -1; offset <= days; offset++) {
    const date = addCalendarDays({
      year: first.year,
      month: first.month,
      day: first.day,
      days: offset,
    });
    const weekday = isoWeekday(date);
    for (const restriction of restrictions) {
      if (!restriction.days.includes(weekday)) continue;
      const startMinutes = hmToMinutes({ value: restriction.start });
      const endMinutes = hmToMinutes({ value: restriction.end });
      const crossesMidnight = endMinutes <= startMinutes;
      const endDate = crossesMidnight
        ? addCalendarDays({ ...date, days: 1 })
        : date;
      const start = zonedTimeToUtc({
        timeZone,
        ...date,
        hour: Math.floor(startMinutes / 60),
        minute: startMinutes % 60,
      });
      const end = zonedTimeToUtc({
        timeZone,
        ...endDate,
        hour: Math.floor(endMinutes / 60),
        minute: endMinutes % 60,
      });
      out.push({ start, end });
    }
  }
  return mergeIntervals({ intervals: out })
    .map((w) => ({
      start: laterOf(w.start, from),
      end: earlierOf(w.end, to),
    }))
    .filter((w) => w.end > w.start);
}

function intersect({
  segment,
  windows,
}: {
  segment: Segment;
  windows: Interval[];
}): Segment[] {
  const out: Segment[] = [];
  for (const window of windows) {
    const start = laterOf(window.start, segment.start);
    const end = earlierOf(window.end, segment.end);
    if (end > start) out.push({ start, end, userIds: segment.userIds });
  }
  return out;
}

// =============================================================================
// Layers
// =============================================================================

/**
 * Whether a rotation of this many hours hands over at the same times of day
 * every day (or every few days). Those times then follow the clock of the
 * schedule's zone. Any other length, for example 5 hours, has no fixed times to
 * keep, so its shifts are counted in elapsed hours.
 */
export function keepsWallTime({ hours }: { hours: number }): boolean {
  return hours > 0 && (24 % hours === 0 || hours % 24 === 0);
}

/** The instant the rotation's `n`-th shift starts. */
function shiftStart({
  layer,
  timeZone,
  n,
}: {
  layer: LayerDefinition;
  timeZone: string;
  n: number;
}): Date {
  const date = parseLocalDate({ value: layer.startDate });
  const minutes = hmToMinutes({ value: layer.handoffTime });
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  if (layer.rotationUnit === "hours") {
    if (!keepsWallTime({ hours: layer.rotationLength })) {
      const first = zonedTimeToUtc({ timeZone, ...date, hour, minute });
      return new Date(first.getTime() + n * layer.rotationLength * HOUR_MS);
    }
    const local = minutes + n * layer.rotationLength * 60;
    return zonedTimeToUtc({
      timeZone,
      ...addCalendarDays({ ...date, days: Math.floor(local / DAY_MINUTES) }),
      hour: Math.floor((local % DAY_MINUTES) / 60),
      minute,
    });
  }
  const step = layer.rotationLength * (layer.rotationUnit === "weeks" ? 7 : 1);
  // Local calendar arithmetic, so the handoff stays at the same wall time
  // across a DST change (a day shift around DST is 23 or 25 hours long).
  const target = addCalendarDays({ ...date, days: n * step });
  return zonedTimeToUtc({ timeZone, ...target, hour, minute });
}

function approxShiftMs({ layer }: { layer: LayerDefinition }): number {
  if (layer.rotationUnit === "hours") return layer.rotationLength * HOUR_MS;
  return (
    layer.rotationLength * (layer.rotationUnit === "weeks" ? 7 : 1) * DAY_MS
  );
}

/**
 * A shift that starts at or before `at`, close to it: a little before the
 * estimate, because a DST change moves a start by an hour (one whole shift of an
 * hourly rotation).
 */
function firstShiftBefore({
  origin,
  at,
  approx,
}: {
  origin: Date;
  at: Date;
  approx: number;
}): number {
  return Math.max(
    0,
    Math.floor((at.getTime() - origin.getTime()) / approx) - 2,
  );
}

/** The number of the shift running at `at`; 0 before the rotation starts. */
function shiftNumberAt({
  layer,
  timeZone,
  at,
}: {
  layer: LayerDefinition;
  timeZone: string;
  at: Date;
}): number {
  const approx = approxShiftMs({ layer });
  if (!Number.isFinite(approx) || approx <= 0) return 0;
  const origin = shiftStart({ layer, timeZone, n: 0 });
  let n = firstShiftBefore({ origin, at, approx });
  while (shiftStart({ layer, timeZone, n: n + 1 }) <= at) n += 1;
  return n;
}

/**
 * The layer's participants without `userId`, ordered so that the rotation goes
 * on from where it is: whoever has the shift at `at` keeps it, and the others
 * follow in the same order. When the removed person has the shift, the next one
 * takes over.
 *
 * Which participant a shift belongs to depends on how many there are, so just
 * dropping the name would hand the running shift to somebody else.
 */
export function participantsWithout({
  layer,
  timeZone,
  userId,
  at,
}: {
  layer: LayerDefinition;
  timeZone: string;
  userId: string;
  at: Date;
}): string[] {
  const { participants } = layer;
  if (layer.simultaneous) return participants.filter((id) => id !== userId);
  const n = participants.length === 0 ? 0 : shiftNumberAt({ layer, timeZone, at });
  const current = n % Math.max(1, participants.length);
  const upcoming = [
    ...participants.slice(current),
    ...participants.slice(0, current),
  ].filter((id) => id !== userId);
  // `upcoming[0]` belongs at the position the running shift now points to.
  const offset = upcoming.length === 0 ? 0 : n % upcoming.length;
  return upcoming.map(
    (_, index) =>
      upcoming[(index - offset + upcoming.length) % upcoming.length] as string,
  );
}

/**
 * The coverage of ONE layer inside `[from, to)`: a rotation shift per
 * participant (or one segment for everyone when `simultaneous`), cut to the
 * layer's restriction windows. Non-overlapping, sorted.
 */
export function layerSegments({
  layer,
  timeZone,
  from,
  to,
}: {
  layer: LayerDefinition;
  timeZone: string;
  from: Date;
  to: Date;
}): Segment[] {
  const count = layer.participants.length;
  if (count === 0 || to <= from) return [];
  const origin = shiftStart({ layer, timeZone, n: 0 });
  const raw: Segment[] = [];

  if (layer.simultaneous) {
    const start = laterOf(origin, from);
    if (to > start)
      raw.push({ start, end: to, userIds: [...layer.participants] });
  } else {
    const approx = approxShiftMs({ layer });
    // A stored length below 1 would never advance the rotation.
    if (!Number.isFinite(approx) || approx <= 0) return [];
    let n = firstShiftBefore({ origin, at: from, approx });
    for (let guard = 0; guard < MAX_SHIFTS_PER_LAYER; guard++) {
      const start = shiftStart({ layer, timeZone, n });
      if (start >= to) break;
      const end = shiftStart({ layer, timeZone, n: n + 1 });
      // A shift inside the hour a DST change skips has no length.
      if (end > from && end > start) {
        raw.push({
          start: laterOf(start, from),
          end: earlierOf(end, to),
          userIds: [layer.participants[n % count] as string],
        });
      }
      n += 1;
    }
  }

  if (layer.restrictions.length === 0) return raw;
  const windows = restrictionWindows({
    restrictions: layer.restrictions,
    timeZone,
    from,
    to,
  });
  return raw.flatMap((segment) => intersect({ segment, windows }));
}

// =============================================================================
// Composition
// =============================================================================

const keyOf = (userIds: readonly string[]): string =>
  userIds.toSorted().join("\u0000");

/** Merge touching segments of the same people. Input sorted, non-overlapping. */
export function mergeSegments({
  segments,
}: {
  segments: Segment[];
}): Segment[] {
  const out: Segment[] = [];
  for (const segment of segments) {
    const last = out.at(-1);
    if (
      last &&
      last.end.getTime() === segment.start.getTime() &&
      keyOf(last.userIds) === keyOf(segment.userIds)
    ) {
      last.end = segment.end;
    } else {
      out.push({ ...segment, userIds: [...segment.userIds] });
    }
  }
  return out;
}

/**
 * `top` over `base`: where `top` has coverage it wins, elsewhere `base` shows
 * through. Both inputs are sorted and non-overlapping.
 */
export function overlaySegments({
  base,
  top,
}: {
  base: Segment[];
  top: Segment[];
}): Segment[] {
  const points = new Set<number>();
  for (const s of [...base, ...top]) {
    points.add(s.start.getTime());
    points.add(s.end.getTime());
  }
  const sorted = [...points].toSorted((a, b) => a - b);
  const out: Segment[] = [];
  let b = 0;
  let t = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i] as number;
    const z = sorted[i + 1] as number;
    while (b < base.length && (base[b] as Segment).end.getTime() <= a) b++;
    while (t < top.length && (top[t] as Segment).end.getTime() <= a) t++;
    const topSegment = top[t];
    const baseSegment = base[b];
    const covering =
      topSegment && topSegment.start.getTime() <= a
        ? topSegment
        : baseSegment && baseSegment.start.getTime() <= a
          ? baseSegment
          : undefined;
    if (covering) {
      out.push({
        start: new Date(a),
        end: new Date(z),
        userIds: [...covering.userIds],
      });
    }
  }
  return mergeSegments({ segments: out });
}

export interface ScheduleSegments {
  /** Overrides over layers: the answer. */
  final: Segment[];
  /** Each layer's own coverage, highest priority first. */
  layers: Array<{ layerId: string; name: string; segments: Segment[] }>;
}

/** The whole native schedule inside `[from, to)`. */
export function computeScheduleSegments({
  layers,
  overrides,
  timeZone,
  from,
  to,
}: {
  layers: LayerDefinition[];
  overrides: OverrideDefinition[];
  timeZone: string;
  from: Date;
  to: Date;
}): ScheduleSegments {
  const ordered = layers.toSorted((a, b) => a.position - b.position);
  const perLayer = ordered.map((layer) => ({
    layerId: layer.id,
    name: layer.name,
    segments: layerSegments({ layer, timeZone, from, to }),
  }));
  // Lowest priority first, so each higher layer overlays what is below it.
  let final: Segment[] = [];
  for (const entry of perLayer.toReversed()) {
    final = overlaySegments({ base: final, top: entry.segments });
  }
  // Oldest override first, so a newer one wins an overlap.
  const orderedOverrides = overrides.toSorted(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  );
  for (const override of orderedOverrides) {
    const start = laterOf(override.start, from);
    const end = earlierOf(override.end, to);
    if (end <= start) continue;
    final = overlaySegments({
      base: final,
      top: [{ start, end, userIds: [override.userId] }],
    });
  }
  return { final, layers: perLayer };
}

/** One shift per person per stretch, sorted by start then user. */
export function segmentsToShifts({
  segments,
}: {
  segments: Segment[];
}): UserShift[] {
  const byUser = new Map<string, UserShift[]>();
  for (const segment of segments) {
    for (const userId of segment.userIds) {
      const list = byUser.get(userId) ?? [];
      const last = list.at(-1);
      if (last && last.end.getTime() === segment.start.getTime()) {
        last.end = segment.end;
      } else {
        list.push({ userId, start: segment.start, end: segment.end });
      }
      byUser.set(userId, list);
    }
  }
  return [...byUser.values()]
    .flat()
    .toSorted(
      (a, b) =>
        a.start.getTime() - b.start.getTime() ||
        a.userId.localeCompare(b.userId),
    );
}

/** The shifts covering the instant `at` (a shift covers `[start, end)`). */
export function shiftsAt({
  shifts,
  at,
}: {
  shifts: UserShift[];
  at: Date;
}): UserShift[] {
  return shifts.filter((s) => s.start <= at && at < s.end);
}

/**
 * The next change of who is on call after `at`: the shifts covering the first
 * handoff where somebody (a different set of people than now) starts. Empty
 * when `shifts` holds no such handoff.
 */
export function nextShifts({
  shifts,
  at,
}: {
  shifts: UserShift[];
  at: Date;
}): UserShift[] {
  const currentKey = keyOf(shiftsAt({ shifts, at }).map((s) => s.userId));
  const starts = [
    ...new Set(
      shifts.filter((s) => s.start > at).map((s) => s.start.getTime()),
    ),
  ].toSorted((a, b) => a - b);
  for (const start of starts) {
    const covering = shiftsAt({ shifts, at: new Date(start) });
    if (
      covering.length > 0 &&
      keyOf(covering.map((s) => s.userId)) !== currentKey
    ) {
      return covering;
    }
  }
  return [];
}

// =============================================================================
// Attachments: system > group > team
// =============================================================================

export type TargetKind = "system" | "group" | "team";

export interface AttachmentDefinition {
  id: string;
  targetKind: TargetKind;
  targetId: string;
  scheduleId: string;
  policyId: string | null;
}

export interface TargetRef {
  kind: TargetKind;
  id: string;
}

/**
 * The order a system looks for an attachment in: the system itself, then its
 * groups (by id, so the choice is stable when several groups carry one), then
 * the teams that own it (owner first, as given).
 */
export function precedenceForSystem({
  systemId,
  groupIds,
  teamIds,
}: {
  systemId: string;
  groupIds: readonly string[];
  teamIds: readonly string[];
}): TargetRef[] {
  return [
    { kind: "system", id: systemId },
    ...groupIds.toSorted().map((id) => ({ kind: "group" as const, id })),
    ...teamIds.map((id) => ({ kind: "team" as const, id })),
  ];
}

/** The order a group looks in: itself, then the teams that own it. */
export function precedenceForGroup({
  groupId,
  teamIds,
}: {
  groupId: string;
  teamIds: readonly string[];
}): TargetRef[] {
  return [
    { kind: "group", id: groupId },
    ...teamIds.map((id) => ({ kind: "team" as const, id })),
  ];
}

export interface ResolvedAttachment {
  attachment: AttachmentDefinition;
  /** The target the attachment sits on (may differ from the one asked for). */
  via: TargetRef;
}

/** The first attachment along `precedence`, or null when none matches. */
export function resolveAttachment({
  precedence,
  attachments,
}: {
  precedence: readonly TargetRef[];
  attachments: readonly AttachmentDefinition[];
}): ResolvedAttachment | null {
  for (const target of precedence) {
    const attachment = attachments.find(
      (a) => a.targetKind === target.kind && a.targetId === target.id,
    );
    if (attachment) return { attachment, via: target };
  }
  return null;
}

// =============================================================================
// Escalation
// =============================================================================

export const DEFAULT_ESCALATION_TIMEOUT_MINUTES = 15;

export interface PolicyLevelDefinition {
  id: string;
  position: number;
  timeoutMinutes: number;
  callFlowId: string | null;
  targets: Array<{ kind: "schedule" | "user" | "team"; id: string }>;
}

export interface PolicyDefinition {
  id: string;
  name: string;
  repeatCount: number;
  levels: PolicyLevelDefinition[];
}

export interface ChainLevel {
  position: number;
  timeoutMinutes: number;
  callFlowId: string | null;
  /** Who each target reaches right now. */
  targets: Array<{
    kind: "schedule" | "user" | "team";
    id: string;
    userIds: string[];
  }>;
  /** Everyone the level reaches, each once. */
  userIds: string[];
}

export interface EscalationChain {
  policyId: string | null;
  repeatCount: number;
  levels: ChainLevel[];
}

/**
 * The escalation chain at one point in time. A policy's levels are resolved
 * with the on-call people of its schedules (`onCallBySchedule`) and the members
 * of its teams (`membersByTeam`); a schedule or team missing from the maps
 * reaches nobody (the caller decides whether that is an error).
 *
 * Without a policy the chain is one level on the attachment's schedule.
 */
export function buildEscalationChain({
  policy,
  fallbackScheduleId,
  onCallBySchedule,
  membersByTeam,
}: {
  policy: PolicyDefinition | null;
  /** The attachment's schedule, used when there is no policy. */
  fallbackScheduleId: string;
  onCallBySchedule: ReadonlyMap<string, readonly string[]>;
  membersByTeam: ReadonlyMap<string, readonly string[]>;
}): EscalationChain {
  const definition: PolicyDefinition = policy ?? {
    id: "",
    name: "",
    repeatCount: 0,
    levels: [
      {
        id: "",
        position: 0,
        timeoutMinutes: DEFAULT_ESCALATION_TIMEOUT_MINUTES,
        callFlowId: null,
        targets: [{ kind: "schedule", id: fallbackScheduleId }],
      },
    ],
  };
  const levels = definition.levels
    .toSorted((a, b) => a.position - b.position)
    .map((level): ChainLevel => {
      const targets = level.targets.map((target) => {
        const userIds =
          target.kind === "user"
            ? [target.id]
            : target.kind === "schedule"
              ? [...(onCallBySchedule.get(target.id) ?? [])]
              : [...(membersByTeam.get(target.id) ?? [])];
        return { kind: target.kind, id: target.id, userIds };
      });
      return {
        position: level.position,
        timeoutMinutes: level.timeoutMinutes,
        callFlowId: level.callFlowId,
        targets,
        userIds: [...new Set(targets.flatMap((t) => t.userIds))],
      };
    });
  return {
    policyId: policy ? policy.id : null,
    repeatCount: definition.repeatCount,
    levels,
  };
}
