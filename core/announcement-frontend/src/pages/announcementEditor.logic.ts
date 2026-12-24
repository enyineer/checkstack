import { requiredMessage } from "@checkstack/common";
import type {
  Announcement,
  AnnouncementDisplayMode,
  AnnouncementSeverity,
  AnnouncementVisibility,
} from "@checkstack/announcement-common";
import { formatDateTime, type EditorIssue, type EditorSectionDef } from "@checkstack/ui";
import { format } from "date-fns";
import { DISPLAY_MODE_LABELS, VISIBILITY_LABELS } from "../components/announcementFacets";
import {
  getAnnouncementStatus,
  type AnnouncementStatus,
} from "../components/announcementStatus.logic";

/**
 * Pure rules of the full-page announcement editor: the draft, what blocks
 * Save, the payload it sends and the one-line section summaries.
 */

/** The editable draft. Times are `datetime-local` strings ("" = none). */
export interface AnnouncementDraft {
  title: string;
  message: string;
  severity: AnnouncementSeverity;
  visibility: AnnouncementVisibility;
  displayMode: AnnouncementDisplayMode;
  active: boolean;
  startsAt: string;
  expiresAt: string;
}

export type AnnouncementSectionId = "message" | "placement" | "schedule" | "preview";

/**
 * The page's sections in the order a person decides: what to say, where and
 * to whom it shows, when it shows, then a look at the result.
 */
export const ANNOUNCEMENT_SECTIONS: ReadonlyArray<EditorSectionDef<AnnouncementSectionId>> = [
  { id: "message", title: "Message" },
  { id: "placement", title: "Where it shows" },
  { id: "schedule", title: "Schedule" },
  { id: "preview", title: "Preview" },
];

/** Field DOM ids (the jump targets of their blockers). */
export const ANNOUNCEMENT_FIELD_IDS = {
  title: "ann-title",
  message: "ann-message",
  startsAt: "ann-starts",
  expiresAt: "ann-expires",
} as const;

/** Same bounds as `CreateAnnouncementInputSchema`. */
export const ANNOUNCEMENT_TITLE_MAX = 200;
export const ANNOUNCEMENT_MESSAGE_MAX = 5000;

const LOCAL_FORMAT = "yyyy-MM-dd'T'HH:mm";

/**
 * The draft's wire value for a date: a zone-less `datetime-local` string that
 * `parseLocalTime` reads back in the same (browser) zone, so the instant
 * round-trips. It is a form value, never shown to the user.
 */
export function toLocalInput(value: Date | undefined): string {
  // ui-kit-allow: date-fns-format a datetime-local form value that round-trips through parseLocalTime in the same zone; it is never displayed
  return value ? format(new Date(value), LOCAL_FORMAT) : "";
}

/** The draft an editor starts from: the announcement, or the defaults. */
export function announcementDraft({
  announcement,
}: {
  announcement?: Announcement;
}): AnnouncementDraft {
  return {
    title: announcement?.title ?? "",
    message: announcement?.message ?? "",
    severity: announcement?.severity ?? "info",
    visibility: announcement?.visibility ?? "all",
    displayMode: announcement?.displayMode ?? "both",
    active: announcement?.active ?? true,
    startsAt: toLocalInput(announcement?.startsAt),
    expiresAt: toLocalInput(announcement?.expiresAt),
  };
}

/** A `datetime-local` value as a Date; undefined when empty or unparseable. */
export function parseLocalTime(value: string): Date | undefined {
  if (value.trim() === "") return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/** What blocks Save, in page order, each anchored on its field. */
export function announcementIssues({
  draft,
}: {
  draft: AnnouncementDraft;
}): EditorIssue<AnnouncementSectionId>[] {
  const issues: EditorIssue<AnnouncementSectionId>[] = [];
  const title = draft.title.trim();
  if (title === "") {
    issues.push({ section: "message", anchor: ANNOUNCEMENT_FIELD_IDS.title, message: requiredMessage({ field: "title" }) });
  } else if (title.length > ANNOUNCEMENT_TITLE_MAX) {
    issues.push({
      section: "message",
      anchor: ANNOUNCEMENT_FIELD_IDS.title,
      message: `Shorten the title to ${ANNOUNCEMENT_TITLE_MAX} characters.`,
    });
  }
  if (draft.message.trim() === "") {
    issues.push({ section: "message", anchor: ANNOUNCEMENT_FIELD_IDS.message, message: requiredMessage({ field: "message" }) });
  } else if (draft.message.length > ANNOUNCEMENT_MESSAGE_MAX) {
    issues.push({
      section: "message",
      anchor: ANNOUNCEMENT_FIELD_IDS.message,
      message: `Shorten the message to ${ANNOUNCEMENT_MESSAGE_MAX} characters.`,
    });
  }
  const startsAt = parseLocalTime(draft.startsAt);
  const expiresAt = parseLocalTime(draft.expiresAt);
  if (draft.startsAt.trim() !== "" && !startsAt) {
    issues.push({ section: "schedule", anchor: ANNOUNCEMENT_FIELD_IDS.startsAt, message: "Enter a valid start time." });
  }
  if (draft.expiresAt.trim() !== "" && !expiresAt) {
    issues.push({ section: "schedule", anchor: ANNOUNCEMENT_FIELD_IDS.expiresAt, message: "Enter a valid end time." });
  }
  if (startsAt && expiresAt && expiresAt <= startsAt) {
    issues.push({
      section: "schedule",
      anchor: ANNOUNCEMENT_FIELD_IDS.expiresAt,
      message: "End the announcement after it starts.",
    });
  }
  return issues;
}

/** The create / update body for a valid draft. */
export function announcementPayload({ draft }: { draft: AnnouncementDraft }) {
  return {
    title: draft.title.trim(),
    message: draft.message,
    severity: draft.severity,
    visibility: draft.visibility,
    displayMode: draft.displayMode,
    active: draft.active,
    startsAt: parseLocalTime(draft.startsAt),
    expiresAt: parseLocalTime(draft.expiresAt),
  };
}

/**
 * The update input: like the create payload, but a cleared time is sent as
 * `null` so the saved start or end time is removed (omitted would keep it).
 */
export function announcementUpdatePayload({ draft }: { draft: AnnouncementDraft }) {
  const payload = announcementPayload({ draft });
  return { ...payload, startsAt: payload.startsAt ?? null, expiresAt: payload.expiresAt ?? null };
}

/** Whether the draft differs from the one it started from. */
export function announcementDraftDirty({
  draft,
  baseline,
}: {
  draft: AnnouncementDraft;
  baseline: AnnouncementDraft;
}): boolean {
  return (Object.keys(baseline) as (keyof AnnouncementDraft)[]).some(
    (key) => draft[key] !== baseline[key],
  );
}

// --- Words ----------------------------------------------------------------------

export const SEVERITY_DESCRIPTIONS: Record<AnnouncementSeverity, string> = {
  info: "General news, such as a new feature or a reminder.",
  warning: "Something people should plan for, such as upcoming maintenance.",
  critical: "Urgent: an outage or a change that affects people right now.",
};

export const DISPLAY_MODE_CHOICES: ReadonlyArray<{
  value: AnnouncementDisplayMode;
  label: string;
  description: string;
}> = [
  {
    value: "both",
    label: DISPLAY_MODE_LABELS.both,
    description: "A strip above every page, plus a card at the top of Home.",
  },
  { value: "banner", label: DISPLAY_MODE_LABELS.banner, description: "A strip above every page." },
  {
    value: "dashboard",
    label: DISPLAY_MODE_LABELS.dashboard,
    description: "A card at the top of Home, and in the Announcements panel of your dashboards.",
  },
];

export const VISIBILITY_CHOICES: ReadonlyArray<{
  value: AnnouncementVisibility;
  label: string;
  description: string;
}> = [
  {
    value: "all",
    label: VISIBILITY_LABELS.all,
    description: "Signed-in users and visitors, including public status pages.",
  },
  {
    value: "authenticated",
    label: VISIBILITY_LABELS.authenticated,
    description: "Only people signed in to Checkstack.",
  },
];

const SEVERITY_WORDS: Record<AnnouncementSeverity, string> = {
  info: "Info",
  warning: "Warning",
  critical: "Critical",
};

/** "Warning: Planned upgrade" / "No title yet". */
export function messageSummary({ draft }: { draft: AnnouncementDraft }): string {
  const title = draft.title.trim();
  return title === "" ? "No title yet" : `${SEVERITY_WORDS[draft.severity]}: ${title}`;
}

/** "Banner and Home, for everyone". */
export function placementSummary({ draft }: { draft: AnnouncementDraft }): string {
  const where = DISPLAY_MODE_CHOICES.find((choice) => choice.value === draft.displayMode)?.label;
  return `${where ?? draft.displayMode}, for ${draft.visibility === "all" ? "everyone" : "signed-in users"}`;
}

/** The lifecycle the draft lands in once saved (Showing now, Scheduled, ...). */
export function draftStatus({
  draft,
  now,
}: {
  draft: AnnouncementDraft;
  now: Date;
}): AnnouncementStatus {
  return getAnnouncementStatus(
    {
      active: draft.active,
      startsAt: parseLocalTime(draft.startsAt) ?? null,
      expiresAt: parseLocalTime(draft.expiresAt) ?? null,
    },
    now,
  );
}

function when(date: Date): string {
  return formatDateTime(date);
}

/**
 * When the draft shows, in words: "Shows right away until you remove it",
 * "Shows from 3 Jan 2027, 09:00 until 4 Jan 2027, 18:00", "Turned off".
 */
export function scheduleSummary({
  draft,
  now,
}: {
  draft: AnnouncementDraft;
  now: Date;
}): string {
  if (!draft.active) return "Turned off: nobody sees it until you turn it on";
  const startsAt = parseLocalTime(draft.startsAt);
  const expiresAt = parseLocalTime(draft.expiresAt);
  if (expiresAt && expiresAt <= now) return `Ended ${when(expiresAt)}: nobody sees it`;
  const start = startsAt && startsAt > now ? `Shows from ${when(startsAt)}` : "Shows right away";
  const end = expiresAt ? `until ${when(expiresAt)}` : "until you remove it";
  return `${start} ${end}`;
}
