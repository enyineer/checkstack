import React, { useMemo, useState } from "react";
import { LayoutDashboard, Plus, Search } from "lucide-react";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import { DashboardsApi } from "@checkstack/dashboards-common";
import {
  Button,
  EmptyState,
  Input,
  PageLayout,
  QueryBoundary,
  Skeleton,
  toastSuccess,
  useToast,
} from "@checkstack/ui";
import { DashboardCard } from "../components/DashboardCard";
import { CreateDashboardDialog } from "../components/CreateDashboardDialog";
import { groupDashboards } from "../lib/group";
import { useHomePins } from "../hooks/useHomePins";
import { addPins, canAddPins, removePin } from "../lib/home-pins";

export const DashboardsListPage: React.FC = () => {
  const client = usePluginClient(DashboardsApi);
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const { allowed, loading: accessLoading } = accessApi.useSurfaceAccess(
    DashboardsApi.contract.listDashboards,
  );
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    DashboardsApi.contract.createDashboard,
  );

  const read = client.listDashboards.useGatedQuery({});
  // Feeds the memoized grouping; rendered only in the QueryBoundary's ready
  // branch below (a failed read shows the error, never "No dashboards yet").
  const data = readyData(read);
  // System names only label the groups and the create dialog's options.
  const systemsData = readyData(catalogClient.listSystems.useGatedQuery({}));
  const systems = useMemo(() => systemsData?.systems ?? [], [systemsData]);
  const systemNames = useMemo(
    () => new Map(systems.map((s) => [s.id, s.name])),
    [systems],
  );

  // One pins query for the whole page; every tile gets a plain toggle.
  const home = useHomePins();
  const toast = useToast();
  const togglePin = (id: string) => {
    if (home.pending) return;
    const pinned = home.pinnedIds.includes(id);
    if (!pinned && !canAddPins({ ids: home.pinnedIds })) return;
    const next = pinned
      ? removePin({ ids: home.pinnedIds, id })
      : addPins({ ids: home.pinnedIds, add: [id] });
    void home.saveMine(next).then(
      () =>
        toastSuccess(
          toast,
          pinned ? "Unpinned from your Home" : "Pinned to your Home",
        ),
      () => {},
    );
  };

  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);

  const groups = useMemo(
    () =>
      groupDashboards({
        dashboards: data?.dashboards ?? [],
        systemNames,
        search,
      }),
    [data, systemNames, search],
  );

  return (
    <PageLayout
      title="Dashboards"
      subtitle="Charts for your systems from health checks, metrics, logs, traces and SLOs"
      allowed={allowed}
      loading={accessLoading}
      loadingKind="cards"
      createAction={
        canCreate ? (
          <Button className="gap-1.5" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            New dashboard
          </Button>
        ) : undefined
      }
    >
      <QueryBoundary
        query={read}
        resource="dashboards"
        loading={
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Skeleton variant="card" />
            <Skeleton variant="card" />
            <Skeleton variant="card" />
          </div>
        }
      >
        {(ready) =>
          ready.dashboards.length === 0 ? (
            <EmptyState
              ownsCreateAction
              icon={<LayoutDashboard className="h-10 w-10" />}
              title="No dashboards yet"
              description="Build a dashboard for a system to see its health, metrics, logs and traces side by side."
              actions={
                canCreate ? (
                  <Button
                    className="gap-1.5"
                    onClick={() => setCreateOpen(true)}
                  >
                    <Plus className="h-4 w-4" />
                    New dashboard
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-6">
              <div className="relative max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search dashboards, systems, tags…"
                  className="pl-9"
                />
              </div>
              {groups.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No dashboards match “{search}”.
                </p>
              ) : (
                groups.map((group) => (
                  <section
                    key={group.systemId ?? "global"}
                    className="space-y-2"
                  >
                    <h2 className="text-sm font-semibold text-muted-foreground">
                      {group.systemName}
                    </h2>
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {group.dashboards.map((d) => (
                        <DashboardCard
                          key={d.id}
                          dashboard={d}
                          pin={
                            home.signedIn && !home.loading
                              ? {
                                  pinned: home.pinnedIds.includes(d.id),
                                  onToggle: () => togglePin(d.id),
                                }
                              : undefined
                          }
                        />
                      ))}
                    </div>
                  </section>
                ))
              )}
            </div>
          )
        }
      </QueryBoundary>
      <CreateDashboardDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        systems={systems}
      />
    </PageLayout>
  );
};
