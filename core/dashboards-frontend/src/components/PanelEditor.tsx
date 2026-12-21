import { resolveText } from "@checkstack/common";
import { type ResolvedTimeRange } from "@checkstack/common";
import React, { Suspense, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Database,
  Eye,
  EyeOff,
  Plus,
  Trash,
} from "lucide-react";
import {
  Button,
  Dialog,
  FieldGroup,
  FormRow,
  DialogContent,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Textarea,
  Tooltip,
  cn,
  formatDateTime,
} from "@checkstack/ui";
import { DASHBOARD_MAX_QUERIES_PER_PANEL, type Panel, type PanelQuery } from "@checkstack/dashboards-common";
import type {
  RegisteredDataSource,
  RegisteredVisualization,
} from "../hooks/registries";
import { nextRefId } from "../lib/layout";
import { DashboardPanel } from "./DashboardPanel";
import { PanelMessage } from "./option-fields";

interface PanelEditorProps {
  /** The panel being edited; null closes the editor. */
  panel: Panel | null;
  /** The dashboard's system; null for a global dashboard (queries pick one). */
  systemId: string | null;
  /** Systems a query on a global dashboard may read from. */
  systems?: ReadonlyArray<{ id: string; name: string }>;
  timeRange: ResolvedTimeRange;
  dataSources: ReadonlyMap<string, RegisteredDataSource>;
  visualizations: ReadonlyMap<string, RegisteredVisualization>;
  onApply: (panel: Panel) => void;
  onClose: () => void;
}

function newQuery({
  panel,
  dataSource,
  systemId,
}: {
  panel: Panel;
  dataSource: RegisteredDataSource;
  systemId: string | null;
}): PanelQuery {
  // On a global dashboard a new query starts on the previous query's system.
  const querySystemId =
    systemId === null ? panel.queries.at(-1)?.systemId : undefined;
  return {
    refId: nextRefId({ existing: panel.queries.map((q) => q.refId) }),
    dataSourceId: dataSource.metadata.dataSourceId,
    query: dataSource.metadata.defaultQuery({
      systemId: systemId ?? querySystemId ?? "",
    }),
    hidden: false,
    ...(querySystemId ? { systemId: querySystemId } : {}),
  };
}

const SystemSelect: React.FC<{
  value: string | undefined;
  systems: ReadonlyArray<{ id: string; name: string }>;
  onChange: (systemId: string) => void;
}> = ({ value, systems, onChange }) => (
  <Select value={value ?? ""} onValueChange={onChange}>
    <SelectTrigger className="w-full min-w-0 text-sm sm:w-56" aria-label="System">
      <SelectValue placeholder="Pick a system" />
    </SelectTrigger>
    <SelectContent>
      {systems.map((system) => (
        <SelectItem key={system.id} value={system.id}>
          {system.name}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);

const DataSourceSelect: React.FC<{
  value: string;
  dataSources: ReadonlyMap<string, RegisteredDataSource>;
  onChange: (dataSourceId: string) => void;
}> = ({ value, dataSources, onChange }) => (
  <Select value={value} onValueChange={onChange}>
    <SelectTrigger className="w-full min-w-0 text-sm sm:w-56">
      <SelectValue placeholder="Data source" />
    </SelectTrigger>
    <SelectContent>
      {[...dataSources.values()].map(({ metadata }) => {
        const Icon = metadata.icon ?? Database;
        return (
          <SelectItem key={metadata.dataSourceId} value={metadata.dataSourceId}>
            <span className="flex items-center gap-2">
              <Icon className="h-3.5 w-3.5 text-muted-foreground" />
              {resolveText(metadata.label)}
            </span>
          </SelectItem>
        );
      })}
    </SelectContent>
  </Select>
);

/** One query of a panel: data source, system, the source's editor, legend. */
export const QueryRow: React.FC<{
  query: PanelQuery;
  systemId: string | null;
  systems: ReadonlyArray<{ id: string; name: string }>;
  dataSources: ReadonlyMap<string, RegisteredDataSource>;
  onChange: (query: PanelQuery) => void;
  /** Omit to hide the remove button (a single-query surface). */
  onRemove?: () => void;
}> = ({
  query,
  systemId: dashboardSystemId,
  systems,
  dataSources,
  onChange,
  onRemove,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const dataSource = dataSources.get(query.dataSourceId);
  const Editor = dataSource?.Editor;
  // A query on a global dashboard names its own system.
  const systemId = query.systemId ?? dashboardSystemId ?? "";
  const picksSystem = dashboardSystemId === null;
  return (
    <div className="rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
          aria-controls={`query-body-${query.refId}`}
          aria-label={`Query ${query.refId}`}
          className="flex items-center gap-1 rounded text-sm font-semibold text-primary hover:bg-accent"
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
          {query.refId}
        </button>
        <DataSourceSelect
          value={query.dataSourceId}
          dataSources={dataSources}
          onChange={(dataSourceId) => {
            const next = dataSources.get(dataSourceId);
            if (!next || dataSourceId === query.dataSourceId) return;
            onChange({
              ...query,
              dataSourceId,
              query: next.metadata.defaultQuery({ systemId }),
            });
          }}
        />
        {picksSystem && (
          <SystemSelect
            value={query.systemId}
            systems={systems}
            onChange={(next) => {
              if (next === query.systemId || !dataSource) return;
              // Stream and check picks are per system: start the query afresh.
              onChange({
                ...query,
                systemId: next,
                query: dataSource.metadata.defaultQuery({ systemId: next }),
              });
            }}
          />
        )}
        {collapsed && dataSource && (
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {dataSource.metadata.describeQuery(query.query)}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Tooltip content={query.hidden ? "Show query" : "Hide query"}>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 p-0"
              aria-label={query.hidden ? "Show query" : "Hide query"}
              onClick={() => onChange({ ...query, hidden: !query.hidden })}
            >
              {query.hidden ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </Button>
          </Tooltip>
          {onRemove && (
            <Tooltip content="Remove query">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                aria-label="Remove query"
                onClick={onRemove}
              >
                <Trash className="h-4 w-4" />
              </Button>
            </Tooltip>
          )}
        </div>
      </div>
      {!collapsed && (
        <div
          id={`query-body-${query.refId}`}
          className={cn("space-y-3 p-3", query.hidden && "opacity-60")}
        >
          {picksSystem && systemId === "" ? (
            <p className="text-sm text-muted-foreground">
              Pick the system this query reads from.
            </p>
          ) : Editor ? (
            <Suspense fallback={<Skeleton className="h-20 w-full" />}>
              <Editor
                systemId={systemId}
                query={query.query}
                onChange={(q) => onChange({ ...query, query: q })}
              />
            </Suspense>
          ) : (
            <p className="text-sm text-destructive">
              The plugin that provides this data source is not installed.
            </p>
          )}
          <FormRow
            size="sm"
            label="Legend"
            hint="A custom name for the line. Leave empty to use the original name."
          >
            <Input
              className="text-sm"
              placeholder="Auto"
              value={query.legend ?? ""}
              onChange={(e) =>
                onChange({
                  ...query,
                  legend: e.target.value === "" ? undefined : e.target.value,
                })
              }
            />
          </FormRow>
        </div>
      )}
    </div>
  );
};

const VisualizationPicker: React.FC<{
  value: string;
  visualizations: ReadonlyMap<string, RegisteredVisualization>;
  onChange: (id: string) => void;
}> = ({ value, visualizations, onChange }) => (
  <div className="grid grid-cols-2 gap-2">
    {[...visualizations.values()].map(({ metadata }) => {
      const Icon = metadata.icon;
      const active = metadata.visualizationId === value;
      return (
        <Tooltip key={metadata.visualizationId} content={resolveText(metadata.description)}>
          <button
            type="button"
            onClick={() => onChange(metadata.visualizationId)}
            className={cn(
              "flex items-center gap-2 rounded-md border px-2.5 py-2 text-left text-sm",
              active
                ? "border-primary bg-hover text-foreground"
                : "border-border bg-card hover:border-primary/50 hover:bg-accent",
            )}
          >
            {Icon && <Icon className="h-4 w-4 shrink-0" />}
            <span className="truncate">{resolveText(metadata.label)}</span>
          </button>
        </Tooltip>
      );
    })}
  </div>
);

/** The editor body; mounted fresh for every panel opened. */
const PanelEditorBody: React.FC<
  Omit<PanelEditorProps, "panel" | "onClose"> & {
    initial: Panel;
    onClose: () => void;
  }
> = ({
  initial,
  systemId,
  systems = [],
  timeRange,
  dataSources,
  visualizations,
  onApply,
  onClose,
}) => {
  const [draft, setDraft] = useState<Panel>(initial);
  const visualization = visualizations.get(draft.type);
  const OptionsEditor = visualization?.metadata.OptionsEditor;
  const acceptsQueries = visualization?.metadata.acceptsQueries ?? true;
  const firstDataSource = useMemo(
    () => [...dataSources.values()][0],
    [dataSources],
  );

  const setQueries = (queries: PanelQuery[]) =>
    setDraft((d) => ({ ...d, queries }));
  const addQuery = () => {
    const last = draft.queries.at(-1);
    const dataSource =
      (last && dataSources.get(last.dataSourceId)) ?? firstDataSource;
    if (!dataSource) return;
    setQueries([
      ...draft.queries,
      newQuery({ panel: draft, dataSource, systemId }),
    ]);
  };

  // Layout elements (no card) only swap with each other, charts with charts.
  const chromeless = visualization?.metadata.chrome === "none";
  const pickable = useMemo(
    () =>
      new Map(
        [...visualizations].filter(
          ([, v]) => (v.metadata.chrome === "none") === chromeless,
        ),
      ),
    [visualizations, chromeless],
  );

  const changeVisualization = (id: string) => {
    const next = visualizations.get(id);
    if (!next || id === draft.type) return;
    // Keep options both visualizations understand (unit, thresholds, ...):
    // option schemas parse leniently and ignore unknown keys.
    setDraft((d) => ({
      ...d,
      type: id,
      options: { ...next.metadata.defaultOptions, ...d.options },
    }));
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-4 border-b border-border px-5 py-3">
        <DialogTitle className="text-base">
          {initial.title ? `Edit panel: ${initial.title}` : "Edit panel"}
        </DialogTitle>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Discard
          </Button>
          <Button size="sm" onClick={() => onApply(draft)}>
            Apply
          </Button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[1fr_22rem]">
        {/* Left: live preview + queries */}
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto bg-surface-inset p-4">
          <div className="h-[38dvh] min-h-[220px] shrink-0">
            <DashboardPanel
              panel={draft}
              systemId={systemId}
              timeRange={timeRange}
              dataSources={dataSources}
              visualizations={visualizations}
              eager
            />
          </div>

          {acceptsQueries ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Queries</h3>
                <span className="text-xs text-muted-foreground">
                  Range: {formatDateTime(timeRange.from)} →{" "}
                  {formatDateTime(timeRange.to)}
                </span>
              </div>
              {dataSources.size === 0 ? (
                <PanelMessage
                  icon={<Database className="h-6 w-6" />}
                  title="No data sources installed"
                  description="Install a plugin that contributes dashboard data sources."
                />
              ) : (
                <>
                  {draft.queries.map((query, index) => (
                    <QueryRow
                      key={query.refId}
                      query={query}
                      systemId={systemId}
                      systems={systems}
                      dataSources={dataSources}
                      onChange={(next) =>
                        setQueries(
                          draft.queries.map((q, i) => (i === index ? next : q)),
                        )
                      }
                      onRemove={() =>
                        setQueries(draft.queries.filter((_, i) => i !== index))
                      }
                    />
                  ))}
                  <Button
                    variant="secondary"
                    size="sm"
                    className="gap-1.5"
                    onClick={addQuery}
                    disabled={
                      draft.queries.length >= DASHBOARD_MAX_QUERIES_PER_PANEL
                    }
                  >
                    <Plus className="h-4 w-4" />
                    Add query
                  </Button>
                </>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              This visualization has no queries - configure it in the options on
              the right.
            </p>
          )}
        </div>

        {/* Right: panel + visualization options */}
        <div className="min-h-0 space-y-5 overflow-y-auto border-t border-border bg-card p-4 lg:border-l lg:border-t-0">
          <FieldGroup title="Panel">
            <FormRow size="sm" label="Title">
              <Input
                className="text-sm"
                value={draft.title}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, title: e.target.value }))
                }
              />
            </FormRow>
            <FormRow
              size="sm"
              label="Description"
              hint={
                chromeless
                  ? "Shown with the title on the dashboard."
                  : "Shown as a tooltip in the panel header."
              }
            >
              <Textarea
                rows={2}
                className="text-sm"
                value={draft.description ?? ""}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    description:
                      e.target.value === "" ? undefined : e.target.value,
                  }))
                }
              />
            </FormRow>
          </FieldGroup>
          <FieldGroup title="Visualization">
            <VisualizationPicker
              value={draft.type}
              visualizations={pickable}
              onChange={changeVisualization}
            />
          </FieldGroup>
          {OptionsEditor && (
            <Suspense fallback={<Skeleton className="h-40 w-full" />}>
              <OptionsEditor
                options={draft.options}
                onChange={(options) => setDraft((d) => ({ ...d, options }))}
              />
            </Suspense>
          )}
        </div>
      </div>
    </div>
  );
};

/** Full-screen panel editor with a live preview, like Grafana's. */
export const PanelEditor: React.FC<PanelEditorProps> = ({
  panel,
  onClose,
  ...rest
}) => (
  <Dialog open={panel !== null} onOpenChange={(open) => !open && onClose()}>
    <DialogContent
      size="full"
      hideCloseButton
      flush
      className="flex h-[90dvh] max-h-[90dvh] w-[96vw] max-w-[96vw] flex-col overflow-hidden"
    >
      {panel && (
        <PanelEditorBody
          key={panel.id}
          initial={panel}
          onClose={onClose}
          {...rest}
        />
      )}
    </DialogContent>
  </Dialog>
);
