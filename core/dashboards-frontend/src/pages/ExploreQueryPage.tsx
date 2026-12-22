import { resolveText } from "@checkstack/common";
import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { Database, Save } from "lucide-react";
import {
  accessApiRef,
  readyData,
  useApi,
  useGlobalScope,
  usePluginClient,
} from "@checkstack/frontend-api";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  DashboardsApi,
  readExploreQueryParams,
  type Panel,
  type PanelQuery,
} from "@checkstack/dashboards-common";
import {
  Button,
  EmptyState,
  PageLayout,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  useInitOnceForKey,
} from "@checkstack/ui";
import { useDataSources, useVisualizations } from "../hooks/registries";
import { DashboardPanel } from "../components/DashboardPanel";
import { QueryRow } from "../components/PanelEditor";
import { CreateDashboardDialog } from "../components/CreateDashboardDialog";
import {
  isSavablePanel,
  panelSystemId,
  seedPanel,
  withDefaultSystem,
} from "../lib/explore-query";

/**
 * Explore > Dashboards > Query: one data-source query, previewed without a
 * dashboard. Opened seeded by "Open as query" in the Signals explorer (or any
 * `buildExploreQueryHref` link); "Save to dashboard" creates a new dashboard
 * holding this panel, through the same create dialog (system, owning team,
 * visibility) as the dashboards list.
 */
export function ExploreQueryPage(): React.ReactElement {
  const [searchParams] = useSearchParams();
  const seed = useMemo(
    () => readExploreQueryParams({ params: searchParams }),
    [searchParams],
  );
  const dataSources = useDataSources();
  const visualizations = useVisualizations();
  const scope = useGlobalScope();
  const timeRange = useMemo(
    () => ({ from: scope.resolved.start, to: scope.resolved.end }),
    [scope.resolved.start, scope.resolved.end],
  );
  const accessApi = useApi(accessApiRef);
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    DashboardsApi.contract.createDashboard,
  );
  const catalogClient = usePluginClient(CatalogApi);
  // Picker options (systems to query and to create the dashboard for).
  const systemsData = readyData(catalogClient.listSystems.useGatedQuery({}));
  const systems = useMemo(() => systemsData?.systems ?? [], [systemsData]);

  // Seed the panel ONCE per seed, as soon as the data source has registered
  // (slot extensions arrive after the first render).
  const seedKey = searchParams.toString();
  const [draft, setDraft] = useState<{ panel: Panel } | undefined>();
  const dataSourceId = seed?.dataSourceId ?? [...dataSources.keys()][0];
  const dataSource = dataSourceId ? dataSources.get(dataSourceId) : undefined;
  useInitOnceForKey({
    value: dataSource,
    key: seedKey,
    onInit: (registered) => {
    setDraft({
      panel: seedPanel({
        seed: seed ?? {
          dataSourceId: registered.metadata.dataSourceId,
          query: {},
        },
        dataSource: registered.metadata,
        visualizations: [...visualizations.values()].map((v) => v.metadata),
      }),
    });
  },
  });

  // A fresh explorer opens on the first system, not on an empty prompt. A
  // seeded link (it names its own system or query) is never changed.
  const firstSystemId = systems[0]?.id;
  const needsDefaultSystem =
    seed === undefined && draft !== undefined && !draft.panel.queries[0]?.systemId;
  useEffect(() => {
    if (!needsDefaultSystem || !firstSystemId || !dataSource) return;
    setDraft((current) =>
      current
        ? {
            panel: withDefaultSystem({
              panel: current.panel,
              systemId: firstSystemId,
              dataSource: dataSource.metadata,
            }),
          }
        : current,
    );
  }, [needsDefaultSystem, firstSystemId, dataSource]);

  const [saveOpen, setSaveOpen] = useState(false);
  const panel = draft?.panel;
  const query = panel?.queries[0];
  const setQuery = (next: PanelQuery) =>
    setDraft((current) =>
      current
        ? { ...current, panel: { ...current.panel, queries: [next] } }
        : current,
    );
  const queryVisualizations = useMemo(
    () =>
      [...visualizations.values()].filter(
        (v) => v.metadata.acceptsQueries && v.metadata.chrome !== "none",
      ),
    [visualizations],
  );

  const missingSource = seed !== undefined && dataSources.size > 0 && !dataSource;

  return (
    <PageLayout
      title="Query"
      subtitle="Try a chart without building a dashboard, then save it to one"
      actions={
        canCreate ? (
          <Button
            variant="secondary"
            disabled={!panel || !isSavablePanel({ panel })}
            onClick={() => setSaveOpen(true)}
          >
            <Save className="mr-1.5 h-4 w-4" />
            Save to dashboard
          </Button>
        ) : undefined
      }
    >
      {missingSource ? (
        <EmptyState
          icon={<Database className="h-8 w-8" />}
          title="Data source not installed"
          description={"This link opens a query of a data source that is not installed on this instance."}
        />
      ) : dataSources.size === 0 && !panel ? (
        <EmptyState
          icon={<Database className="h-8 w-8" />}
          title="No data sources installed"
          description="Install a plugin that contributes dashboard data sources."
        />
      ) : !panel || !query ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton variant="chart" />
          <Skeleton variant="row" />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="h-[40dvh] min-h-[240px]">
            <DashboardPanel
              panel={panel}
              systemId={null}
              timeRange={timeRange}
              dataSources={dataSources}
              visualizations={visualizations}
              eager
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">Show as</span>
            <Select
              value={panel.type}
              onValueChange={(type) => {
                const next = visualizations.get(type);
                if (!next) return;
                setDraft((current) =>
                  current
                    ? {
                        ...current,
                        panel: {
                          ...current.panel,
                          type,
                          options: {
                            ...next.metadata.defaultOptions,
                            ...current.panel.options,
                          },
                        },
                      }
                    : current,
                );
              }}
            >
              <SelectTrigger className="w-56 text-sm" aria-label="Visualization">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {queryVisualizations.map(({ metadata }) => (
                  <SelectItem
                    key={metadata.visualizationId}
                    value={metadata.visualizationId}
                  >
                    {resolveText(metadata.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <QueryRow
            query={query}
            systemId={null}
            systems={systems}
            dataSources={dataSources}
            onChange={setQuery}
          />
        </div>
      )}
      {panel && saveOpen && (
        <CreateDashboardDialog
          open={saveOpen}
          onOpenChange={setSaveOpen}
          systems={systems}
          seedPanels={[panel]}
          initialSystemId={panelSystemId({ panel })}
        />
      )}
    </PageLayout>
  );
}
