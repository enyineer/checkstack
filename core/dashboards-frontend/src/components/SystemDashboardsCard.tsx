import React from "react";
import { Link, useSearchParams } from "react-router";
import { LayoutDashboard, Plus } from "lucide-react";
import { accessApiRef, useApi, usePluginClient, type SlotContext } from "@checkstack/frontend-api";
import { countLabel, resolveRoute } from "@checkstack/common";
import type { SystemTabsSlot } from "@checkstack/catalog-common";
import { DashboardsApi, dashboardsRoutes } from "@checkstack/dashboards-common";
import { Button, DetailCard, EmptyHint, QueryErrorState, Skeleton } from "@checkstack/ui";
import { ADD_DASHBOARD_INTENT, wantsNewDashboard } from "../system-hub.logic";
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
  // The dialog is in the URL (`?action=add`): the empty tab and the page's
  // menu open it with a link.
  const [searchParams, setSearchParams] = useSearchParams();
  const setCreateOpen = (open: boolean) => {
    const next = new URLSearchParams(searchParams);
    if (open) next.set("action", ADD_DASHBOARD_INTENT);
    else next.delete("action");
    setSearchParams(next, { replace: true });
  };
  const systemId = system?.id ?? "";

  const read = client.listDashboardsForSystem.useGatedQuery(
    { systemId },
    { enabled: systemId !== "" },
  );
  const { allowed: canCreate } = accessApi.useProcedureAccess(DashboardsApi.contract.createDashboard);

  const createOpen = canCreate && wantsNewDashboard({ searchParams });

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
            New dashboard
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
        <EmptyHint className="px-[var(--d-pad)] py-3">
          No dashboards yet. Create one to chart this system&apos;s health, metrics, logs and traces.
        </EmptyHint>
      ) : (
        <div className="divide-y divide-border/50">
          {dashboards.map((d) => (
            <Link
              key={d.id}
              to={resolveRoute(dashboardsRoutes.routes.view, { dashboardId: d.id })}
              className="flex items-center justify-between gap-3 px-[var(--d-pad)] py-2.5 no-underline hover:bg-hover [@media(pointer:coarse)]:min-h-11"
            >
              <span className="min-w-0 truncate text-sm font-medium text-foreground">{d.title}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {countLabel({ count: d.panelCount, singular: "panel" })}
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
