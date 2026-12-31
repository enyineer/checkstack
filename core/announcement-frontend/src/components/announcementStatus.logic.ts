import { z } from "zod";
import type { AnnouncementSeverity } from "@checkstack/announcement-common";
import type { StatusOrNeutral } from "@checkstack/common";

/**
 * The lifecycle status of an announcement, derived purely from its `active`
 * flag and its optional `startsAt` / `expiresAt` window relative to `now`.
 *
 * Schema-backed (not a bare union) so the manage page's Status filter can PARSE
 * a `<Select>`'s string value against the very same definition the type comes
 * from - one source, no hand-maintained second list to drift.
 */
export const AnnouncementStatusEnum = z.enum([
  "active",
  "scheduled",
  "expired",
  "inactive",
]);
export type AnnouncementStatus = z.infer<typeof AnnouncementStatusEnum>;

/** The minimal lifecycle-relevant shape of an announcement. */
export interface AnnouncementLifecycle {
  active: boolean;
  startsAt?: Date | null;
  expiresAt?: Date | null;
}

/**
 * Classifies an announcement into its lifecycle status. Pure: takes `now` so it
 * is deterministic and unit-testable.
 */
export function getAnnouncementStatus(
  announcement: AnnouncementLifecycle,
  now: Date = new Date(),
): AnnouncementStatus {
  if (!announcement.active) return "inactive";

  if (announcement.startsAt && new Date(announcement.startsAt) > now) {
    return "scheduled";
  }

  if (announcement.expiresAt && new Date(announcement.expiresAt) <= now) {
    return "expired";
  }

  return "active";
}

/**
 * Maps a lifecycle status onto its Porcelain status, for the AGGREGATE view
 * only - the manage page's 4-up stat strip, where each card IS a lifecycle
 * bucket.
 *
 * Individual announcements are NOT marked by lifecycle: a row's status is its
 * SEVERITY (`announcementSeverityToKind` in `announcement-common`) and its
 * lifecycle is stated as a neutral word.
 *
 * - `active` is live right now: up.
 * - `inactive` was deliberately switched off: paused (two bars, uncolored).
 * - `scheduled` and `expired` are lifecycle words with no health meaning:
 *   neutral (no glyph), told apart by their labels.
 */
export function statusToKind(status: AnnouncementStatus): StatusOrNeutral {
  switch (status) {
    case "active": {
      return "up";
    }
    case "inactive": {
      return "paused";
    }
    case "scheduled":
    case "expired": {
      return "neutral";
    }
  }
}

/**
 * Impact rank for announcement severity: loudest first (lowest number), so an
 * ascending sort on the Severity column surfaces what shouts most rather than
 * what happens to come first alphabetically ("critical, info, warning").
 * Mirrors `incidentSeverityRank` in incident-frontend.
 */
export const announcementSeverityRank: Record<AnnouncementSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

/**
 * Lifecycle rank for announcement status: live first, then not-yet-live, then
 * the two inert states - the same order the stat strip lists its buckets in, so
 * sorting the Status column and reading the cards agree. An alphabetical sort
 * would interleave them meaninglessly ("active, expired, inactive, scheduled").
 */
export const announcementStatusRank: Record<AnnouncementStatus, number> = {
  active: 0,
  scheduled: 1,
  expired: 2,
  inactive: 3,
};

/** The ordered status buckets shown in the manage-page stat summary. */
export const STATUS_BUCKETS: readonly {
  status: AnnouncementStatus;
  label: string;
}[] = [
  { status: "active", label: "Showing now" },
  { status: "scheduled", label: "Scheduled" },
  { status: "expired", label: "Ended" },
  { status: "inactive", label: "Off" },
] as const;

/** The word for one status, the same in the list, its filter and the tiles. */
export function announcementStatusLabel({ status }: { status: AnnouncementStatus }): string {
  return STATUS_BUCKETS.find((bucket) => bucket.status === status)?.label ?? status;
}

/**
 * Tallies a list of announcements into per-status counts. Pure and total: every
 * status key is present even when its count is zero.
 */
export function tallyStatuses(
  announcements: readonly AnnouncementLifecycle[],
  now: Date = new Date(),
): Record<AnnouncementStatus, number> {
  const counts: Record<AnnouncementStatus, number> = {
    active: 0,
    scheduled: 0,
    expired: 0,
    inactive: 0,
  };
  for (const announcement of announcements) {
    counts[getAnnouncementStatus(announcement, now)] += 1;
  }
  return counts;
}
