import React from "react";
import { KpiValue, StatusBadge } from "@checkstack/ui";
import type { Announcement } from "@checkstack/announcement-common";
import {
  STATUS_BUCKETS,
  statusToKind,
  tallyStatuses,
} from "./announcementStatus.logic";

/**
 * A 4-up number-led stat strip summarizing the announcement list by lifecycle
 * status. Derived purely from the already-loaded array - no new data or query.
 * Each tile is a flat card: the count as a `KpiValue` and the bucket as a
 * `StatusBadge` (active up, inactive paused, scheduled / expired neutral).
 */
export const AnnouncementStatSummary: React.FC<{
  announcements: readonly Announcement[];
}> = ({ announcements }) => {
  const counts = React.useMemo(
    () => tallyStatuses(announcements),
    [announcements],
  );

  return (
    <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {STATUS_BUCKETS.map(({ status, label }) => (
        <div
          key={status}
          className="rounded-lg border border-border bg-card p-[var(--d-pad)]"
        >
          <KpiValue value={counts[status]} size="card" />
          <div className="mt-1">
            <StatusBadge size="sm" status={statusToKind(status)} label={label} />
          </div>
        </div>
      ))}
    </div>
  );
};
