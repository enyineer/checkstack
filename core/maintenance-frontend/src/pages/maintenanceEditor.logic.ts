import { formatDuration, countLabel, requiredMessage } from "@checkstack/common";
import {
  formatClockTime,
  getDisplayIntlZone,
  startOfZonedDay,
  zonedParts,
  type EditorIssue,
} from "@checkstack/ui";

/**
 * Pure logic of the maintenance editor page (`MaintenanceEditorPage`).
 *
 * The page derives a per-field error map that drives both the inline
 * {@link FormError} messages and the save bar's blockers: the form is valid iff
 * the map is empty, so what the user sees inline and what Save reports can
 * never disagree. The window helpers (defaults, duration, the friendly
 * summary) live here too so they are unit-tested without rendering.
 */

/** The fields of the maintenance editor that can carry a validation error. */
export type MaintenanceFormField = "title" | "systems" | "startAt" | "endAt";

/** Per-field error messages, keyed by {@link MaintenanceFormField}. */
export type MaintenanceFieldErrors = Partial<
  Record<MaintenanceFormField, string>
>;

/** Inputs needed to validate the maintenance editor fields. */
export interface MaintenanceFormValues {
  title: string;
  selectedSystemCount: number;
  startAt: Date | undefined;
  endAt: Date | undefined;
}

/**
 * Derive the per-field error map for the maintenance editor:
 * - `title`: a non-empty (trimmed) title is required;
 * - `systems`: at least one affected system must be selected;
 * - `startAt` / `endAt`: both timestamps must be present, and the end must be
 *   strictly after the start (surfaced on the `endAt` field).
 *
 * Every failing field is reported independently so the user sees all problems
 * at once rather than one-at-a-time. An empty map means the form is valid.
 */
export function deriveMaintenanceFieldErrors({
  title,
  selectedSystemCount,
  startAt,
  endAt,
}: MaintenanceFormValues): MaintenanceFieldErrors {
  const errors: MaintenanceFieldErrors = {};

  if (!title.trim()) {
    errors.title = requiredMessage({ field: "title" });
  }
  if (selectedSystemCount === 0) {
    errors.systems = requiredMessage({ field: "at least one system", verb: "choose" });
  }
  if (!startAt) {
    errors.startAt = requiredMessage({ field: "start date" });
  }
  if (!endAt) {
    errors.endAt = requiredMessage({ field: "end date" });
  } else if (startAt && endAt <= startAt) {
    errors.endAt = "Enter an end date after the start date.";
  }

  return errors;
}

/** Whether the derived error map represents a valid (submittable) form. */
export function isMaintenanceFormValid(
  errors: MaintenanceFieldErrors,
): boolean {
  return Object.keys(errors).length === 0;
}

/**
 * Length of the window in milliseconds, for the editor's duration field.
 * `undefined` while a date is missing or the end is not after the start (the
 * end field already shows that error).
 */
export function windowDurationMs({
  startAt,
  endAt,
}: {
  startAt: Date | undefined;
  endAt: Date | undefined;
}): number | undefined {
  if (!startAt || !endAt) return undefined;
  const ms = endAt.getTime() - startAt.getTime();
  return ms > 0 ? ms : undefined;
}

/** The end of a window that starts at `startAt` and lasts `durationMs`. */
export function endAtForDuration({
  startAt,
  durationMs,
}: {
  startAt: Date | undefined;
  durationMs: number | undefined;
}): Date | undefined {
  if (!startAt || durationMs === undefined || durationMs <= 0) return undefined;
  return new Date(startAt.getTime() + durationMs);
}

/**
 * The window after moving its start: the end moves along so the window keeps
 * its length (rescheduling a 2-hour window keeps it 2 hours). Without a valid
 * length the end stays where it is.
 */
export function moveWindowStart({
  startAt,
  endAt,
  nextStart,
}: {
  startAt: Date | undefined;
  endAt: Date | undefined;
  nextStart: Date | undefined;
}): { startAt: Date | undefined; endAt: Date | undefined } {
  const durationMs = windowDurationMs({ startAt, endAt });
  const movedEnd = endAtForDuration({ startAt: nextStart, durationMs });
  return { startAt: nextStart, endAt: movedEnd ?? endAt };
}

// --- Page structure ------------------------------------------------------------

/** The sections of the editor page, in page order. */
export type MaintenanceSectionId =
  | "what"
  | "when"
  | "systems"
  | "notifications"
  | "ownership";

/** DOM ids of the fields a save blocker jumps to. */
export const maintenanceFieldAnchors: Record<MaintenanceFormField, string> = {
  title: "mt-title",
  startAt: "mt-start",
  endAt: "mt-end",
  systems: "mt-systems",
};

const FIELD_SECTION: Record<MaintenanceFormField, MaintenanceSectionId> = {
  title: "what",
  startAt: "when",
  endAt: "when",
  systems: "systems",
};

/** Page order of the fields, so blockers are listed top to bottom. */
const FIELD_ORDER: MaintenanceFormField[] = ["title", "startAt", "endAt", "systems"];

/**
 * The save bar's blockers: one per field error, in page order, each anchored on
 * its field so "Fix before saving" jumps straight to it.
 */
export function maintenanceEditorIssues({
  errors,
}: {
  errors: MaintenanceFieldErrors;
}): EditorIssue<MaintenanceSectionId>[] {
  return FIELD_ORDER.flatMap((field) => {
    const message = errors[field];
    return message
      ? [
          {
            section: FIELD_SECTION[field],
            anchor: maintenanceFieldAnchors[field],
            message,
          },
        ]
      : [];
  });
}

// --- Draft -----------------------------------------------------------------------

/** Everything the editor saves. */
export interface MaintenanceDraft {
  title: string;
  description: string;
  startAt: Date | undefined;
  endAt: Date | undefined;
  systemIds: string[];
  suppressNotifications: boolean;
  /** Owning team picked on create (never sent on update). */
  ownerTeamId: string | null;
}

const QUARTER_HOUR_MS = 15 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/**
 * The window a new maintenance starts with: one hour long, starting at the
 * first quarter hour at least an hour from now (10:07 -> 11:15 to 12:15), so
 * the times read cleanly and leave room to announce it.
 */
export function defaultMaintenanceWindow({ now }: { now: Date }): {
  startAt: Date;
  endAt: Date;
} {
  const earliest = now.getTime() + HOUR_MS;
  const start = Math.ceil(earliest / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;
  return { startAt: new Date(start), endAt: new Date(start + HOUR_MS) };
}

/** A new maintenance's draft, pre-scoped to `systemIds` (e.g. from a system page). */
export function newMaintenanceDraft({
  now,
  systemIds = [],
}: {
  now: Date;
  systemIds?: string[];
}): MaintenanceDraft {
  return {
    title: "",
    description: "",
    ...defaultMaintenanceWindow({ now }),
    systemIds: [...systemIds],
    suppressNotifications: false,
    ownerTeamId: null,
  };
}

/** The draft of an existing maintenance, as saved. */
export function draftFromMaintenance({
  maintenance,
}: {
  maintenance: {
    title: string;
    description?: string | null;
    startAt: string | Date;
    endAt: string | Date;
    systemIds: string[];
    suppressNotifications: boolean;
  };
}): MaintenanceDraft {
  return {
    title: maintenance.title,
    description: maintenance.description ?? "",
    startAt: new Date(maintenance.startAt),
    endAt: new Date(maintenance.endAt),
    systemIds: [...maintenance.systemIds],
    suppressNotifications: maintenance.suppressNotifications,
    ownerTeamId: null,
  };
}

const sameInstant = (a: Date | undefined, b: Date | undefined) =>
  a?.getTime() === b?.getTime();

const sameIds = (a: string[], b: string[]) => {
  const left = a.toSorted();
  const right = b.toSorted();
  return left.length === right.length && left.every((id, i) => id === right[i]);
};

/** Whether the draft differs from what it started as (unsaved changes). */
export function isMaintenanceDraftDirty({
  draft,
  baseline,
}: {
  draft: MaintenanceDraft;
  baseline: MaintenanceDraft;
}): boolean {
  return (
    draft.title !== baseline.title ||
    draft.description !== baseline.description ||
    !sameInstant(draft.startAt, baseline.startAt) ||
    !sameInstant(draft.endAt, baseline.endAt) ||
    !sameIds(draft.systemIds, baseline.systemIds) ||
    draft.suppressNotifications !== baseline.suppressNotifications ||
    draft.ownerTeamId !== baseline.ownerTeamId
  );
}

// --- Window summary ------------------------------------------------------------

const DAY_MS = 86_400_000;

/** The display zone's calendar day of an instant, as that day's midnight. */
function dayStart({ date }: { date: Date }): number {
  return startOfZonedDay({ t: date.getTime(), zone: getDisplayIntlZone() });
}

/** Whether two instants fall on the same calendar day in the display zone. */
function isSameDisplayDay({ a, b }: { a: Date; b: Date }): boolean {
  return dayStart({ date: a }) === dayStart({ date: b });
}

/** "Today", "Tomorrow", "Yesterday" or "Mon, Mar 4" (with the year when not this year), in the display zone. */
function dayLabel({ date, now }: { date: Date; now: Date }): string {
  // Days are counted on the display zone's calendar (a DST day is 23 or 25
  // hours, so round instead of dividing exactly).
  const dayDelta = Math.round((dayStart({ date }) - dayStart({ date: now })) / DAY_MS);
  if (dayDelta === 0) return "Today";
  if (dayDelta === 1) return "Tomorrow";
  if (dayDelta === -1) return "Yesterday";
  const zone = getDisplayIntlZone();
  const sameYear =
    zonedParts({ t: date.getTime(), zone }).year === zonedParts({ t: now.getTime(), zone }).year;
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: zone,
  });
}

/** "Today" as it reads in the middle of a sentence; weekdays and months stay capital. */
function inSentence(text: string): string {
  return text.replace(/^(Today|Tomorrow|Yesterday)/, (word) => word.toLowerCase());
}

/**
 * The window in words, e.g. "Today 4:21 AM to 5:21 AM (1 hour)" or
 * "Today 10:00 PM to tomorrow 2:00 AM (4 hours)". `undefined` while a date is
 * missing or the end is not after the start.
 */
export function describeMaintenanceWindow({
  startAt,
  endAt,
  now,
}: {
  startAt: Date | undefined;
  endAt: Date | undefined;
  now: Date;
}): string | undefined {
  const durationMs = windowDurationMs({ startAt, endAt });
  if (!startAt || !endAt || durationMs === undefined) return undefined;
  const start = `${dayLabel({ date: startAt, now })} ${formatClockTime({ value: startAt })}`;
  const endDay = isSameDisplayDay({ a: startAt, b: endAt })
    ? ""
    : `${inSentence(dayLabel({ date: endAt, now }))} `;
  const length = formatDuration({ ms: durationMs, style: "words", smallest: "min" });
  return `${start} to ${endDay}${formatClockTime({ value: endAt })} (${length})`;
}

/** Where the window sits relative to now. */
export type MaintenanceWindowTiming = "upcoming" | "running" | "ended";

export function maintenanceWindowTiming({
  startAt,
  endAt,
  now,
}: {
  startAt: Date | undefined;
  endAt: Date | undefined;
  now: Date;
}): MaintenanceWindowTiming | undefined {
  if (!startAt || !endAt || endAt <= startAt) return undefined;
  if (endAt <= now) return "ended";
  if (startAt <= now) return "running";
  return "upcoming";
}

/**
 * What Save will do, one line each, for the save bar: the first line names
 * the window and how many systems it covers; the rest are the side effects.
 */
export function maintenanceSaveSummary({
  mode,
  draft,
  now,
}: {
  mode: "create" | "edit";
  draft: MaintenanceDraft;
  now: Date;
}): string[] {
  // Until a title is typed there is nothing to quote: never echo a placeholder.
  const title = draft.title.trim();
  const subject = title ? `"${title}"` : "a maintenance window";
  const window = describeMaintenanceWindow({
    startAt: draft.startAt,
    endAt: draft.endAt,
    now,
  });
  const count = draft.systemIds.length;
  const systems = countLabel({ count, singular: "system" });
  const verb = mode === "create" ? "Schedules" : "Saves";
  return [
    `${verb} ${subject}${window ? ` for ${inSentence(window)}` : ""}${count > 0 ? ` on ${systems}` : ""}.`,
    draft.suppressNotifications
      ? "Alerts about these systems are held back while it runs."
      : "Alerts are sent as usual while it runs.",
    mode === "create"
      ? "Followers are notified when you save."
      : "Followers are not notified of an edit: post a status update to tell them.",
  ];
}
