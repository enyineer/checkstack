import { stripMarkdown, formatRelativeTime } from "@checkstack/ui";
import type { Notification } from "@checkstack/notification-common";
import { NotificationTimes } from "./NotificationTimes";

interface CollapsedGroupTimelineProps {
  /**
   * The full chronological list of notifications in the group, newest
   * first. The first item (the representative) is rendered above the
   * timeline by the parent, so this component skips it.
   */
  notifications: Notification[];
  variant?: "bell" | "page";
  /** Shown under the list when the server capped the members it returned. */
  truncationNote?: string;
  /** The id the thread's disclosure button points at with aria-controls. */
  id?: string;
}

/**
 * Compact timeline of older entries in a collapsed notification group.
 * Each row shows the relative time, title, and a one-line body excerpt.
 * The representative (newest) entry is rendered separately by the parent
 * card; this component only renders the historical tail.
 */
export function CollapsedGroupTimeline({
  notifications,
  variant = "bell",
  truncationNote,
  id,
}: CollapsedGroupTimelineProps) {
  const older = notifications.slice(1);
  if (older.length === 0) return <></>;

  const sizeClass = variant === "page" ? "text-sm" : "text-xs";

  return (
    <div
      id={id}
      className={`mt-2 border-t border-border pt-2 space-y-2 ${sizeClass}`}
    >
      {older.map((n) => (
        <div key={n.id} className="flex flex-col gap-0.5">
          <span className="text-muted-foreground">{formatRelativeTime(n.createdAt)}</span>
          <span className="font-medium text-foreground line-clamp-1">
            {n.title}
          </span>
          <NotificationTimes details={n.details} className={sizeClass} />
          {n.body && (
            <span className="text-muted-foreground line-clamp-2">
              {stripMarkdown(n.body)}
            </span>
          )}
        </div>
      ))}
      {truncationNote && (
        <p className="text-muted-foreground italic">{truncationNote}</p>
      )}
    </div>
  );
}
