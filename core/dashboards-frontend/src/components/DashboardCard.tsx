import React from "react";
import { Link } from "react-router";
import { formatDistanceToNow } from "date-fns";
import { LayoutDashboard } from "lucide-react";
import { resolveRoute } from "@checkstack/common";
import { dashboardsRoutes, type DashboardSummary } from "@checkstack/dashboards-common";
import { Badge, cn, usePerformance } from "@checkstack/ui";

/** A dashboard tile for list pages. */
export const DashboardCard: React.FC<{ dashboard: DashboardSummary }> = ({ dashboard }) => {
  const { isLowPower } = usePerformance();
  return (
    <Link
      to={resolveRoute(dashboardsRoutes.routes.view, { dashboardId: dashboard.id })}
      className={cn(
        "group flex flex-col gap-2 rounded-lg border border-border bg-card p-4 no-underline shadow-sm hover:border-primary/50",
        !isLowPower && "transition-[border-color,box-shadow] hover:shadow-md",
      )}
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 rounded-md bg-primary/10 p-1.5 text-primary">
          <LayoutDashboard className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-foreground group-hover:text-primary">
            {dashboard.title}
          </p>
          {dashboard.description && (
            <p className="line-clamp-2 text-sm text-muted-foreground">{dashboard.description}</p>
          )}
        </div>
      </div>
      <div className="mt-auto flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <span>
          {dashboard.panelCount} {dashboard.panelCount === 1 ? "panel" : "panels"}
        </span>
        <span aria-hidden>·</span>
        <span>updated {formatDistanceToNow(new Date(dashboard.updatedAt), { addSuffix: true })}</span>
        {dashboard.tags.map((tag) => (
          <Badge key={tag} variant="secondary" className="px-1.5 py-0 text-[10px]">
            {tag}
          </Badge>
        ))}
      </div>
    </Link>
  );
};
