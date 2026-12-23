import { linkClass } from "@checkstack/ui";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { notificationRoutes } from "@checkstack/notification-common";
import { useHasConnectedChannel } from "../../first-steps-done";

/**
 * Shown in the follow menu while the person follows something but has no
 * connected delivery channel (the fresh-install default): following then only
 * fills the bell, which "Following" alone does not say.
 *
 * Mounted only inside the open menu, so its one (shared, cached) query never
 * runs per row of a list.
 */
export function NoChannelHint({
  onNavigate,
}: {
  onNavigate: () => void;
}): React.ReactElement | null {
  const connected = useHasConnectedChannel();
  if (connected !== false) return null;
  return (
    <div className="border-b border-border bg-surface-inset px-4 py-2.5 text-xs text-muted-foreground">
      You will only see this in the bell.{" "}
      <Link
        to={resolveRoute(notificationRoutes.routes.settings)}
        className={linkClass}
        onClick={onNavigate}
      >
        Connect a channel
      </Link>{" "}
      to be told by email or chat.
    </div>
  );
}
