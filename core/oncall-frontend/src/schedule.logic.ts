import { countLabel, requiredMessage } from "@checkstack/common";
import { formatClockTime } from "@checkstack/ui";
import {
  addCalendarDays,
  computeScheduleSegments,
  hmToMinutes,
  isValidTimeZone,
  segmentsToShifts,
  zonedParts,
  zonedTimeToUtc,
  type LayerDefinition,
  type LayerInput,
  type Restriction,
  type RotationUnit,
  type ScheduleDetail,
  type Shift,
} from "@checkstack/oncall-common";

/** How far ahead the editor's timeline looks. */
export const PREVIEW_DAYS = 14;

export type ScheduleSectionId =
  | "general"
  | "source"
  | "layers"
  | "people"
  | "preview"
  | "overrides"
  | "attachments";

export interface LayerDraft {
  /** Stable key for React and error lookup (the saved id, or a new one). */
  key: string;
  name: string;
  startDate: string;
  handoffTime: string;
  rotationLength: number;
  rotationUnit: RotationUnit;
  simultaneous: boolean;
  participants: string[];
  restrictions: Restriction[];
}

export interface ScheduleDraft {
  name: string;
  description: string;
  timeZone: string;
  ownerTeamId: string | null;
  layers: LayerDraft[];
}

/** Anchors of the fields a blocker can point at. */
export const scheduleFieldAnchors = {
  name: "oc-name",
  timeZone: "oc-timezone",
  layers: "oc-layers",
  layer: (key: string) => `oc-layer-${key}`,
} as const;

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

export function localDateString({
  at,
  timeZone,
}: {
  at: Date;
  timeZone: string;
}): string {
  const p = zonedParts({ at, timeZone });
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

let layerCounter = 0;
const newLayerKey = (): string => `new-${++layerCounter}`;

export function newLayerDraft({
  index,
  now,
  timeZone,
}: {
  index: number;
  now: Date;
  timeZone: string;
}): LayerDraft {
  return {
    key: newLayerKey(),
    name: index === 0 ? "Primary" : `Layer ${index + 1}`,
    startDate: localDateString({ at: now, timeZone }),
    handoffTime: "09:00",
    rotationLength: 1,
    rotationUnit: "weeks",
    simultaneous: false,
    participants: [],
    restrictions: [],
  };
}

export function newScheduleDraft({
  now,
  timeZone,
}: {
  now: Date;
  timeZone: string;
}): ScheduleDraft {
  return {
    name: "",
    description: "",
    timeZone,
    ownerTeamId: null,
    layers: [newLayerDraft({ index: 0, now, timeZone })],
  };
}

export function draftFromSchedule({
  schedule,
}: {
  schedule: ScheduleDetail;
}): ScheduleDraft {
  return {
    name: schedule.name,
    description: schedule.description ?? "",
    timeZone: schedule.timeZone,
    ownerTeamId: null,
    layers: schedule.layers
      .toSorted((a, b) => a.position - b.position)
      .map((layer) => ({
        key: layer.id,
        name: layer.name,
        startDate: layer.startDate,
        handoffTime: layer.handoffTime,
        rotationLength: layer.rotationLength,
        rotationUnit: layer.rotationUnit,
        simultaneous: layer.simultaneous,
        participants: [...layer.participants],
        restrictions: layer.restrictions.map((r) => ({
          ...r,
          days: [...r.days],
        })),
      })),
  };
}

export function layerInputsFromDraft({
  draft,
}: {
  draft: ScheduleDraft;
}): LayerInput[] {
  return draft.layers.map((layer) => ({
    name: layer.name.trim(),
    startDate: layer.startDate,
    handoffTime: layer.handoffTime,
    rotationLength: layer.rotationLength,
    rotationUnit: layer.rotationUnit,
    simultaneous: layer.simultaneous,
    participants: layer.participants,
    restrictions: layer.restrictions,
  }));
}

/** The resolution model of the draft, for the live preview. First layer wins. */
export function layerDefinitionsFromDraft({
  draft,
}: {
  draft: ScheduleDraft;
}): LayerDefinition[] {
  return draft.layers.map((layer, position) => ({
    id: layer.key,
    name: layer.name.trim() || `Layer ${position + 1}`,
    position,
    startDate: layer.startDate,
    handoffTime: layer.handoffTime,
    rotationLength: layer.rotationLength,
    rotationUnit: layer.rotationUnit,
    simultaneous: layer.simultaneous,
    participants: layer.participants,
    restrictions: layer.restrictions,
  }));
}

export interface ScheduleErrors {
  name?: string;
  timeZone?: string;
  layers?: string;
  /** By layer key. */
  layer: Record<string, string>;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function validTime(value: string): boolean {
  try {
    hmToMinutes({ value });
    return true;
  } catch {
    return false;
  }
}

export function deriveScheduleErrors({
  draft,
}: {
  draft: ScheduleDraft;
}): ScheduleErrors {
  const errors: ScheduleErrors = { layer: {} };
  if (draft.name.trim() === "") errors.name = requiredMessage({ field: "name" });
  if (!isValidTimeZone({ timeZone: draft.timeZone })) {
    errors.timeZone = requiredMessage({ field: "time zone", verb: "choose" });
  }
  if (draft.layers.length === 0) {
    errors.layers =
      "Add at least one layer: a schedule without one has nobody on call.";
  }
  for (const layer of draft.layers) {
    const label = layer.name.trim() || "This layer";
    if (layer.name.trim() === "") {
      errors.layer[layer.key] = requiredMessage({ field: "name" });
    } else if (layer.participants.length === 0) {
      errors.layer[layer.key] = `${label} needs at least one person.`;
    } else if (new Set(layer.participants).size !== layer.participants.length) {
      errors.layer[layer.key] = `${label} lists the same person twice.`;
    } else if (!DATE.test(layer.startDate)) {
      errors.layer[layer.key] = `${label} needs a start date.`;
    } else if (!validTime(layer.handoffTime)) {
      errors.layer[layer.key] = `${label} needs a handoff time.`;
    } else if (
      !layer.simultaneous &&
      (!Number.isInteger(layer.rotationLength) || layer.rotationLength < 1)
    ) {
      errors.layer[layer.key] =
        `${label} needs a rotation length of at least 1.`;
    } else if (
      layer.restrictions.some(
        (r) =>
          r.days.length === 0 ||
          !validTime(r.start) ||
          !validTime(r.end) ||
          r.start === r.end,
      )
    ) {
      errors.layer[layer.key] =
        `${label} has a time window without days, or one that starts and ends at the same time.`;
    }
  }
  return errors;
}

export interface ScheduleIssue {
  section: ScheduleSectionId;
  anchor: string;
  message: string;
}

/** The save blockers, in the order the sections appear. */
export function scheduleIssues({
  errors,
  draft,
}: {
  errors: ScheduleErrors;
  draft: ScheduleDraft;
}): ScheduleIssue[] {
  const issues: ScheduleIssue[] = [];
  if (errors.name) {
    issues.push({
      section: "general",
      anchor: scheduleFieldAnchors.name,
      message: errors.name,
    });
  }
  if (errors.timeZone) {
    issues.push({
      section: "general",
      anchor: scheduleFieldAnchors.timeZone,
      message: errors.timeZone,
    });
  }
  if (errors.layers) {
    issues.push({
      section: "layers",
      anchor: scheduleFieldAnchors.layers,
      message: errors.layers,
    });
  }
  for (const layer of draft.layers) {
    const message = errors.layer[layer.key];
    if (message) {
      issues.push({
        section: "layers",
        anchor: scheduleFieldAnchors.layer(layer.key),
        message,
      });
    }
  }
  return issues;
}

export function isScheduleDraftDirty({
  draft,
  baseline,
}: {
  draft: ScheduleDraft;
  baseline: ScheduleDraft;
}): boolean {
  return JSON.stringify(draft) !== JSON.stringify(baseline);
}

const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** "Mon to Fri", "Sat, Sun", "every day". */
export function describeDays({ days }: { days: readonly number[] }): string {
  const sorted = [...new Set(days)].toSorted((a, b) => a - b);
  if (sorted.length === 7) return "every day";
  if (sorted.length === 0) return "no days";
  const first = sorted[0] as number;
  const last = sorted.at(-1) as number;
  if (sorted.length > 2 && last - first === sorted.length - 1) {
    return `${WEEKDAY_NAMES[first - 1]} to ${WEEKDAY_NAMES[last - 1]}`;
  }
  return sorted.map((d) => WEEKDAY_NAMES[d - 1]).join(", ");
}

/** A stored "17:00" on the viewer's own clock: "5:00 PM" or "17:00". */
export function wallClock({ time }: { time: string }): string {
  if (!validTime(time)) return time;
  return formatClockTime({
    value: new Date(hmToMinutes({ value: time }) * 60_000),
    timeZone: "UTC",
  });
}

/** One line on a layer: "2 people. Rotates every week, handoff 9:00 AM. Always on." */
export function describeLayer({ layer }: { layer: LayerDraft }): string {
  if (layer.participants.length === 0) {
    return "Nobody yet. Add people to put this layer on call.";
  }
  const people = countLabel({
    count: layer.participants.length,
    singular: "person",
    plural: "people",
  });
  const every =
    layer.rotationLength === 1
      ? layer.rotationUnit.replace(/s$/, "")
      : `${layer.rotationLength} ${layer.rotationUnit}`;
  const rotation = layer.simultaneous
    ? "Everyone on call together"
    : `Rotates every ${every}, handoff ${wallClock({ time: layer.handoffTime })}`;
  const windows = layer.restrictions
    .map(
      (r) =>
        `${describeDays({ days: r.days })}, ${wallClock({ time: r.start })} to ${wallClock({ time: r.end })}`,
    )
    .join("; ");
  return `${people}. ${rotation}. ${windows === "" ? "Always on" : `On call ${windows}`}.`;
}

/** The whole days the timeline shows: from the start of today in the schedule's zone. */
export function previewRange({
  now,
  timeZone,
}: {
  now: Date;
  timeZone: string;
}): { from: Date; to: Date } {
  const zone = isValidTimeZone({ timeZone }) ? timeZone : "UTC";
  const { year, month, day } = zonedParts({ at: now, timeZone: zone });
  const midnight = (days: number): Date =>
    zonedTimeToUtc({
      timeZone: zone,
      ...addCalendarDays({ year, month, day, days }),
      hour: 0,
      minute: 0,
    });
  return { from: midnight(0), to: midnight(PREVIEW_DAYS) };
}

export interface Preview {
  final: Shift[];
  layers: Array<{ layerId: string; name: string; shifts: Shift[] }>;
}

/**
 * The timeline preview of a (possibly unsaved) draft over `[from, to)`, with
 * the same pure resolution the backend uses. Overrides are included so the
 * preview matches what is on call.
 */
export function previewDraft({
  draft,
  overrides,
  people,
  from,
  to,
}: {
  draft: ScheduleDraft;
  overrides: ScheduleDetail["overrides"];
  people: ReadonlyMap<string, string | null>;
  from: Date;
  to: Date;
}): Preview {
  const computed = computeScheduleSegments({
    layers: layerDefinitionsFromDraft({ draft }),
    overrides: overrides.map((o) => ({
      id: o.id,
      userId: o.userId,
      start: o.start,
      end: o.end,
      createdAt: o.createdAt,
    })),
    timeZone: isValidTimeZone({ timeZone: draft.timeZone })
      ? draft.timeZone
      : "UTC",
    from,
    to,
  });
  const toShifts = (
    segments: Parameters<typeof segmentsToShifts>[0]["segments"],
  ): Shift[] =>
    segmentsToShifts({ segments }).map((s) => ({
      user: { userId: s.userId, name: people.get(s.userId) ?? null },
      start: s.start,
      end: s.end,
    }));
  return {
    final: toShifts(computed.final),
    layers: computed.layers.map((l) => ({
      layerId: l.layerId,
      name: l.name,
      shifts: toShifts(l.segments),
    })),
  };
}

/** Quick override presets, as durations from now. */
export const OVERRIDE_PRESETS = [
  { id: "4h", label: "4 hours", ms: 4 * 3_600_000 },
  { id: "8h", label: "8 hours", ms: 8 * 3_600_000 },
  { id: "1d", label: "1 day", ms: 86_400_000 },
  { id: "3d", label: "3 days", ms: 3 * 86_400_000 },
  { id: "7d", label: "1 week", ms: 7 * 86_400_000 },
] as const;

export function overrideRange({
  start,
  durationMs,
}: {
  start: Date;
  durationMs: number;
}): { start: Date; end: Date } {
  return { start, end: new Date(start.getTime() + durationMs) };
}

/** Why an override cannot be added yet, or null. */
export function overrideIssue({
  userId,
  start,
  end,
}: {
  userId: string | undefined;
  start: Date | undefined;
  end: Date | undefined;
}): string | null {
  if (!userId) return "Choose who covers.";
  if (!start || !end) return "Choose when the cover starts and ends.";
  if (end <= start) return "The cover must end after it starts.";
  return null;
}

/**
 * A plain calendar day (`YYYY-MM-DD`, the schedule's own zone) as a local
 * `Date` at midnight, for the date picker. Only the day parts matter, so the
 * browser's zone never shifts it. `undefined` for anything that is not a day.
 */
export function parseLocalDate({ text }: { text: string }): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return undefined;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  return date.getMonth() === month - 1 && date.getDate() === day ? date : undefined;
}

const padTwo = (value: number): string => String(value).padStart(2, "0");

/** The `YYYY-MM-DD` of a picked local day (the inverse of {@link parseLocalDate}). */
export function formatLocalDate({ date }: { date: Date }): string {
  return `${date.getFullYear()}-${padTwo(date.getMonth() + 1)}-${padTwo(date.getDate())}`;
}
