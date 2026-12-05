import React from "react";
import { useParams } from "react-router";
import { LayoutDashboard } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { DashboardsApi } from "@checkstack/dashboards-common";
import { EmptyState, Skeleton } from "@checkstack/ui";
import { DashboardView } from "../components/DashboardView";

const noSave = async () => {};

/**
 * A dashboard published to `public`, without the app chrome. Visitors need
 * not sign in; every panel still loads with the visitor's own (anonymous)
 * permissions, so panels show only what the anonymous role may read.
 */
export const PublicDashboardPage: React.FC = () => {
  const { dashboardId = "" } = useParams();
  const client = usePluginClient(DashboardsApi);
  const { data: dashboard, isLoading } = client.getPublishedDashboard.useQuery(
    { id: dashboardId },
    { enabled: dashboardId !== "" },
  );
  return (
    <div className="min-h-dvh bg-background p-4 sm:p-6">
      {isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-96 w-full" />
        </div>
      ) : dashboard ? (
        <DashboardView dashboard={dashboard} variant="public" canEdit={false} saving={false} onSave={noSave} />
      ) : (
        <EmptyState
          icon={<LayoutDashboard className="h-10 w-10" />}
          title="Dashboard not available"
          description="This dashboard does not exist or is not published publicly."
        />
      )}
    </div>
  );
};
