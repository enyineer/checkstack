import React from "react";
import { Link } from "react-router";
import { ListOrdered } from "lucide-react";
import type { UserMenuItemsContext } from "@checkstack/frontend-api";
import { DropdownMenuItem } from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
import { queueAccess, pluginMetadata } from "@checkstack/queue-common";
import { infrastructureRoutes } from "@checkstack/infrastructure-common";

export const QueueUserMenuItems = ({
  accessRules: userPerms,
}: UserMenuItemsContext) => {
  const qualifiedId = `${pluginMetadata.pluginId}.${queueAccess.settings.read.id}`;
  const canRead = userPerms.includes("*") || userPerms.includes(qualifiedId);

  if (!canRead) {
    return <React.Fragment />;
  }

  return (
    // The queue settings are a tab of the Queue and cache settings page (the
    // tab id is the queue's InfrastructureTabsSlot extension id).
    <Link
      to={`${resolveRoute(infrastructureRoutes.routes.config)}?tab=queue.infrastructure.tab`}
    >
      <DropdownMenuItem icon={<ListOrdered className="h-4 w-4" />}>
        Queue Settings
      </DropdownMenuItem>
    </Link>
  );
};
