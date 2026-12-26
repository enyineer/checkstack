import { Link } from "react-router";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  notificationContract,
  notificationRoutes,
  notificationRoutingSettingsPage,
} from "@checkstack/notification-common";
import { BellOff } from "lucide-react";
import { Button, EmptyState, SettingsLink } from "@checkstack/ui";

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
      <EmptyState
        embedded
        icon={<BellOff className="h-10 w-10" />}
        title="No notification channel is switched on yet"
        description="Turn one on for everyone, such as email or chat, then come back here to connect it."
        actions={
          <Button asChild variant="primary">
            <Link to={resolveRoute(notificationRoutes.routes.routing)}>
              Turn on a channel
            </Link>
          </Button>
        }
      />
    );
  }
  return (
    <EmptyState
      embedded
      icon={<BellOff className="h-10 w-10" />}
      title="No notification channel is switched on yet"
      description={
        <>
          Ask an administrator to turn one on in{" "}
          <SettingsLink page={notificationRoutingSettingsPage} />.
        </>
      }
    />
  );
}
