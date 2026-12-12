import React from "react";
import { useParams } from "react-router";
import { LayoutDashboard } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import { DashboardsApi } from "@checkstack/dashboards-common";
import { EmptyState, ErrorState, Skeleton } from "@checkstack/ui";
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
  const read = client.getPublishedDashboard.useGatedQuery(
    { id: dashboardId },
    { enabled: dashboardId !== "" },
  );
  const dashboard = read.state === "ready" ? read.data : undefined;
  return (
    <div className="min-h-dvh bg-background p-4 sm:p-6">
      {read.state === "loading" ? (
        <div className="space-y-4">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-96 w-full" />
        </div>
      ) : read.state === "error" ? (
        <ErrorState
          title="Could not load this dashboard"
          description="Something went wrong while loading it. Retry in a moment."
          onRetry={() => void read.refetch()}
        />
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
