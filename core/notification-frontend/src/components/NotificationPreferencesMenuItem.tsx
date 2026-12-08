import { useNavigate } from "react-router";
import { BellRing } from "lucide-react";
import { DropdownMenuItem } from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
import { notificationRoutes } from "@checkstack/notification-common";

/** Account menu link to Settings > Notifications. */
export function NotificationPreferencesMenuItem() {
  const navigate = useNavigate();
  return (
    <DropdownMenuItem
      onClick={() =>
        void navigate(resolveRoute(notificationRoutes.routes.settings))
      }
      icon={<BellRing className="h-4 w-4" />}
    >
      Notification preferences
    </DropdownMenuItem>
  );
}
