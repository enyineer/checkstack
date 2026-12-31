import { cn } from "@checkstack/ui";
import type { NotificationDetails } from "@checkstack/notification-common";
import { formatTimeRange } from "./notificationDisplay.logic";

/**
 * The times a notification tells about ("When: Dec 22, 2:00 PM to 3:00 PM"),
 * in the reader's own time zone, on a line of their own.
 */
export function NotificationTimes({
  details,
  className,
}: {
  details: NotificationDetails | undefined;
  className?: string;
}) {
  const times = details?.times ?? [];
  if (times.length === 0) return null;
  return (
    <div className={cn("text-sm", className)}>
      {times.map((time) => (
        <p key={`${time.label}-${time.start}`}>
          <span className="font-medium">{time.label}:</span> {formatTimeRange(time)}
        </p>
      ))}
    </div>
  );
}
