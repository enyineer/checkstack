import { Link } from "react-router";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  notificationContract,
  notificationRoutes,
} from "@checkstack/notification-common";
import { Button } from "@checkstack/ui";

/**
 * What "Your channels" says when no delivery channel is switched on for
 * everyone yet (the fresh-install default). Someone who can turn channels on
 * gets the link to where that happens (Settings > Organization > Notification
 * routing), so the First steps "Connect a notification channel" step is not a
 * dead end for the admin; everyone else is told who turns them on.
 */
export function NoChannelsNotice(): React.ReactElement {
  const accessApi = useApi(accessApiRef);
  const { allowed: canEnable } = accessApi.useProcedureAccess(
    notificationContract.updateDeliveryStrategy,
  );
  if (canEnable) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-sm text-muted-foreground">
          No delivery channel is switched on yet. Turn one on for everyone, such
          as email or chat, then come back here to connect it.
        </p>
        <Button asChild size="sm" variant="primary">
          <Link to={resolveRoute(notificationRoutes.routes.routing)}>
            Turn on a channel
          </Link>
        </Button>
      </div>
    );
  }
  return (
    <p className="text-sm text-muted-foreground">
      No delivery channel is switched on yet. Ask a notification administrator
      to turn one on under Settings, Organization, Notification routing.
    </p>
  );
}
