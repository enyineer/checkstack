import { Link } from "react-router";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import {
  Button,
  Card,
  cn,
  DeleteIconButton,
  formatRelativeTime,
  linkClass,
  Markdown,
  RowActionMenu,
  StatusBadge,
  Subheading,
  useIsMobile,
  usePerformance,
} from "@checkstack/ui";
import { countLabel } from "@checkstack/common";
import type { NotificationThread } from "@checkstack/notification-common";
import { CollapsedGroupTimeline } from "./CollapsedGroupTimeline";
import { presentImportance } from "./notificationDisplay.logic";
import { NotificationSubjects } from "./NotificationSubjects";
import { NotificationTimes } from "./NotificationTimes";
import { isThreadCollapsed, timelineTruncationNote } from "./threads.logic";

/** One conversation of the inbox: its newest notification and what can be done. */
export function InboxCard({
  thread,
  expanded,
  onToggleExpanded,
  onMarkRead,
  onDelete,
  markingRead = false,
  deleting = false,
}: {
  thread: NotificationThread;
  /** Whether the earlier updates are shown. */
  expanded: boolean;
  onToggleExpanded: () => void;
  onMarkRead: () => void;
  onDelete: () => void;
  markingRead?: boolean;
  deleting?: boolean;
}) {
  const { isLowPower } = usePerformance();
  const isMobile = useIsMobile();
  const notification = thread.representative;
  const collapsed = isThreadCollapsed({ thread });
  const unread = thread.unreadCount > 0;
  const importance = presentImportance({ importance: notification.importance });
  return (
    <div className="group relative">
      <Card
        className={cn(
          "relative overflow-hidden p-[var(--d-pad)] group-hover:border-border-strong",
          !isLowPower && "transition-colors",
          // Read rows recede to the inset surface so the eye lands on what
          // still needs attention.
          !unread && "bg-surface-inset",
        )}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1.5">
              <StatusBadge size="sm" status={importance.status} label={importance.label} />
              {collapsed && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-5 gap-0.5 whitespace-nowrap px-1.5 text-xs"
                  onClick={onToggleExpanded}
                  aria-expanded={expanded}
                  aria-controls={`thread-history-${thread.key}`}
                  aria-label="Update history"
                >
                  +{countLabel({ count: thread.count - 1, singular: "update" })}
                  {expanded ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </Button>
              )}
            </div>
            <Subheading className={cn("leading-snug", !unread && "text-muted-foreground")}>
              {notification.title}
            </Subheading>
            <p className="mt-0.5 whitespace-nowrap text-xs text-muted-foreground">
              {formatRelativeTime(notification.createdAt)}
            </p>
            <NotificationTimes details={notification.details} className="mt-1" />
            <Markdown size="sm" className="text-muted-foreground mt-1">
              {notification.body}
            </Markdown>
            {notification.subjects && notification.subjects.length > 0 && (
              <NotificationSubjects subjects={notification.subjects} maxVisible={5} />
            )}
            {notification.action && (
              <div className="flex gap-2 mt-2">
                <Link
                  to={notification.action.url}
                  className={cn(linkClass, "text-sm font-medium")}
                  onClick={() => {
                    if (unread) onMarkRead();
                  }}
                >
                  {notification.action.label}
                </Link>
              </div>
            )}
            {collapsed && expanded && (
              <CollapsedGroupTimeline
                id={`thread-history-${thread.key}`}
                notifications={thread.notifications}
                truncationNote={timelineTruncationNote({ thread })}
                variant="page"
              />
            )}
          </div>
          {isMobile ? (
            // Phone: one "..." menu instead of a red trash icon on every card.
            <RowActionMenu
              label="Notification actions"
              items={[
                ...(unread
                  ? [
                      {
                        label: "Mark as read",
                        icon: Check,
                        onClick: onMarkRead,
                        disabledReason: markingRead ? "Saving..." : undefined,
                      },
                    ]
                  : []),
                {
                  kind: "delete" as const,
                  onClick: onDelete,
                  disabledReason: deleting ? "Deleting..." : undefined,
                },
              ]}
            />
          ) : (
            <div
              className={cn(
                "flex items-center gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100",
                !isLowPower && "transition-opacity",
              )}
            >
              {unread && (
                // One request marks the whole thread read, so the badge clears
                // even when the thread is longer than the timeline shows.
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onMarkRead}
                  disabled={markingRead}
                  title="Mark as read"
                  aria-label="Mark as read"
                >
                  <Check className="h-4 w-4" />
                </Button>
              )}
              <DeleteIconButton
                onClick={onDelete}
                disabled={deleting}
                label="Delete notification"
              />
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
