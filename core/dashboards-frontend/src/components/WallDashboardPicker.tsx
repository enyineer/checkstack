import React, { useEffect, useMemo } from "react";
import { Link } from "react-router";
import { usePluginClient } from "@checkstack/frontend-api";
import { loadErrorText, resolveRoute } from "@checkstack/common";
import { DashboardsApi, dashboardsRoutes } from "@checkstack/dashboards-common";
import type { WallLinkTargetPickerProps } from "@checkstack/triage-common";
import {
  QueryErrorState,
  linkClass,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@checkstack/ui";

/**
 * Dashboard picker of the create-wall-link dialog. Lists the dashboards the
 * caller can open (`listDashboards` is already narrowed to what they can see);
 * the server re-checks the choice when the link is created.
 */
export const WallDashboardPicker: React.FC<WallLinkTargetPickerProps> = ({
  value,
  onChange,
  labelledBy,
  onAvailabilityChange,
}) => {
  const client = usePluginClient(DashboardsApi);
  const read = client.listDashboards.useGatedQuery({});
  const isLoading = read.state === "loading";
  const data = read.state === "ready" ? read.data : undefined;
  const dashboards = useMemo(
    () =>
      (data?.dashboards ?? []).toSorted((a, b) => a.title.localeCompare(b.title)),
    [data],
  );
  // Only a READY empty list is "no dashboards"; a failed or denied read says
  // so instead.
  const empty = read.state === "ready" && dashboards.length === 0;
  const available = read.state === "loading" || (read.state === "ready" && !empty);
  useEffect(() => {
    onAvailabilityChange?.(available);
  }, [available, onAvailabilityChange]);
  if (read.state === "error") {
    return (
      <QueryErrorState
        compact
        resource="dashboards"
        error={read.error}
        onRetry={() => void read.refetch()}
      />
    );
  }
  if (read.state === "denied" || read.state === "idle") {
    return (
      <p className="rounded border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
        You do not have access to dashboards.
      </p>
    );
  }
  if (empty) {
    return (
      <p className="rounded border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
        You can see no dashboards yet.{" "}
        <Link
          to={resolveRoute(dashboardsRoutes.routes.list)}
          className={linkClass}
        >
          New dashboard
        </Link>{" "}
        first, then come back to share it.
      </p>
    );
  }
  return (
    <Select
      value={value ?? null}
      onValueChange={(id) => onChange({ id })}
      disabled={isLoading}
    >
      <SelectTrigger aria-labelledby={labelledBy}>
        <SelectValue
          placeholder={isLoading ? "Loading dashboards..." : "Pick a dashboard"}
        />
      </SelectTrigger>
      <SelectContent>
        {dashboards.map((dashboard) => (
          <SelectItem key={dashboard.id} value={dashboard.id}>
            {dashboard.title}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};

/** The title of the dashboard a wall link shows, for the list of wall links. */
export const WallDashboardName: React.FC<{ targetId: string }> = ({ targetId }) => {
  const client = usePluginClient(DashboardsApi);
  const read = client.listDashboards.useGatedQuery({});
  if (read.state === "loading") return <>...</>;
  if (read.state !== "ready") return <>{loadErrorText({ thing: "its name" })}</>;
  const dashboard = read.data.dashboards.find((entry) => entry.id === targetId);
  return <>{dashboard?.title ?? "deleted, or you cannot see it"}</>;
};
