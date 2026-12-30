import { linkClass } from "@checkstack/ui";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { notificationRoutes } from "@checkstack/notification-common";
import { useBellOnlyReason } from "../../first-steps-done";

/**
 * Shown in the follow menu while following something only fills the bell,
 * which "Following" alone does not say: no connected delivery channel (the
 * fresh-install default), or only channels that take on-call alerts.
 *
 * Mounted only inside the open menu, so its one (shared, cached) query never
 * runs per row of a list.
 */
export function NoChannelHint({
  onNavigate,
}: {
  onNavigate: () => void;
}): React.ReactElement | null {
  const reason = useBellOnlyReason();
  if (!reason) return null;
  const onCallOnly = reason === "on-call-only";
  return (
    <div className="border-b border-border bg-surface-inset px-4 py-2.5 text-xs text-muted-foreground">
      You will only see this in the bell.{" "}
      {onCallOnly && "Your channels take on-call alerts only. "}
      <Link
        to={resolveRoute(notificationRoutes.routes.settings)}
        className={linkClass}
        onClick={onNavigate}
      >
        {onCallOnly ? "Change what they send" : "Connect a channel"}
      </Link>{" "}
      {onCallOnly ? "to be told there too." : "to be told by email or chat."}
    </div>
  );
}
