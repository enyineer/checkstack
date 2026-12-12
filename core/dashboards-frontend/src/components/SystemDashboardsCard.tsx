import React, { useState } from "react";
import { Link } from "react-router";
import { LayoutDashboard, Plus } from "lucide-react";
import { accessApiRef, useApi, usePluginClient, type SlotContext } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import type { SystemTabsSlot } from "@checkstack/catalog-common";
import { DashboardsApi, dashboardsRoutes } from "@checkstack/dashboards-common";
import { Button, DetailCard, QueryErrorState, Skeleton } from "@checkstack/ui";
import { CreateDashboardDialog } from "./CreateDashboardDialog";

type Props = SlotContext<typeof SystemTabsSlot>;

/**
 * "Dashboards" card on the system detail page: links to the system's
 * dashboards plus a create shortcut. Hides itself when the system has none
 * and the viewer cannot create one, and when the viewer may not list them. A
 * failed read shows the error, never "No dashboards yet".
 */
export const SystemDashboardsCard: React.FC<Props> = ({ system }) => {
  const client = usePluginClient(DashboardsApi);
  const accessApi = useApi(accessApiRef);
  const [createOpen, setCreateOpen] = useState(false);
  const systemId = system?.id ?? "";

  const read = client.listDashboardsForSystem.useGatedQuery(
    { systemId },
    { enabled: systemId !== "" },
  );
  const { allowed: canCreate } = accessApi.useProcedureAccess(DashboardsApi.contract.createDashboard);

  if (!system || read.state === "denied" || read.state === "idle") return null;
  const dashboards = read.state === "ready" ? read.data.dashboards : [];
  if (read.state === "ready" && dashboards.length === 0 && !canCreate) return null;

  return (
    <DetailCard className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-border/50 px-[var(--d-pad)] py-3">
        <div className="flex items-center gap-2">
          <LayoutDashboard className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-semibold">Dashboards</span>
        </div>
        {canCreate && (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            onClick={() => setCreateOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            New
          </Button>
        )}
      </div>
      {read.state === "loading" ? (
        <div className="px-[var(--d-pad)] py-3">
          <Skeleton className="h-5 w-full" />
        </div>
      ) : read.state === "error" ? (
        <div className="px-[var(--d-pad)] py-3">
          <QueryErrorState
            error={read.error}
            onRetry={() => void read.refetch()}
            resource="dashboards"
          />
        </div>
      ) : dashboards.length === 0 ? (
        <p className="px-[var(--d-pad)] py-3 text-sm text-muted-foreground">
          No dashboards yet. Create one to chart this system&apos;s health, metrics, logs and traces.
        </p>
      ) : (
        <div className="divide-y divide-border/50">
          {dashboards.map((d) => (
            <Link
              key={d.id}
              to={resolveRoute(dashboardsRoutes.routes.view, { dashboardId: d.id })}
              className="flex items-center justify-between gap-3 px-[var(--d-pad)] py-2.5 no-underline hover:bg-muted/50"
            >
              <span className="min-w-0 truncate text-sm font-medium text-foreground">{d.title}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {d.panelCount} {d.panelCount === 1 ? "panel" : "panels"}
              </span>
            </Link>
          ))}
        </div>
      )}
      {createOpen && (
        <CreateDashboardDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          systems={[system]}
          fixedSystemId={system.id}
        />
      )}
    </DetailCard>
  );
};
