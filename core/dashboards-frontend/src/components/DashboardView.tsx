import React, { useCallback, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useIsFetching } from "@tanstack/react-query";
import {
  LayoutDashboard,
  Plus,
  Settings2,
} from "lucide-react";
import {
  readyData,
  useBreadcrumbLabel,
  usePluginClient,
} from "@checkstack/frontend-api";
import { resolveRoute, resolveText } from "@checkstack/common";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  DASHBOARD_MAX_PANELS,
  DASHBOARD_WIDGET_PANEL_TYPE,
  dashboardsRoutes,
  type Dashboard,
  type Panel,
} from "@checkstack/dashboards-common";
import {
  ActionIcon,
  Badge,
  Button,
  useConfirm,
  Dialog,
  DialogContent,
  DialogTitle,
  EmptyState,
  PageLayout,
  Tooltip,
  EditorSaveBar,
  useSaveShortcut,
  useUnsavedChangesGuard,
} from "@checkstack/ui";
import { useDataSources, useVisualizations } from "../hooks/registries";
import { useDashboardWidgets } from "../hooks/widgets";
import { useDashboardTime } from "../hooks/useDashboardTime";
import {
  addPanel,
  duplicatePanel,
  newPanelId,
  replacePanel,
} from "../lib/layout";
import { widgetPanel } from "../lib/widget-panels";
import { readUrlState } from "../lib/url-state";
import {
  BUILTIN_VISUALIZATION_IDS,
  suggestVisualization,
} from "../visualizations/builtins";
import { DashboardGrid } from "./DashboardGrid";
import { DashboardPanel } from "./DashboardPanel";
import { PanelEditor } from "./PanelEditor";
import { RefreshPicker, TimeRangePicker } from "./TimeControls";
import {
  DashboardSettingsDialog,
  type DashboardMeta,
} from "./DashboardSettingsDialog";
import { WidgetPickerDialog } from "./WidgetPickerDialog";
import { AddMenu } from "./AddMenu";

export interface DashboardViewProps {
  dashboard: Dashboard;
  systemName?: string;
  /**
   * `page`: the dashboard's own page (breadcrumbs, full chrome).
   * `pinned`: pinned to Home: read-only, the grid only (the Home section
   *   renders the title and actions), its own time range from the
   *   dashboard's settings; opening a panel goes to the dashboard's page.
   * `public`: read-only, for visitors of a public dashboard.
   * `kiosk`: wall mode (`?kiosk`): read-only, title only, no toolbar - the
   *   time range and refresh come from the URL / global scope.
   */
  variant: "page" | "pinned" | "public" | "kiosk";
  canEdit: boolean;
  saving: boolean;
  /** Persist the draft; resolving leaves edit mode. */
  onSave: (draft: Dashboard) => Promise<void>;
  /** Present when the caller may delete it; called after confirmation. */
  onDelete?: () => void;
  /** The deletion runs: there is nothing left to save when the page changes. */
  deleting?: boolean;
  /** Extra toolbar actions (e.g. the Home pin menu). */
  extraActions?: React.ReactNode;
}

/** The full dashboard: toolbar, grid, panel/widget editors and viewer. */
export const DashboardView: React.FC<DashboardViewProps> = ({
  dashboard,
  systemName,
  variant,
  canEdit: canEditProp,
  saving,
  onSave,
  onDelete,
  deleting = false,
  extraActions,
}) => {
  const [params, setParams] = useSearchParams();
  const dataSources = useDataSources();
  const visualizations = useVisualizations();
  const widgets = useDashboardWidgets();
  const pinned = variant === "pinned";
  // Several dashboards can be pinned on Home: each keeps its own range.
  const time = useDashboardTime({ defaults: dashboard.settings, standalone: pinned });
  const navigate = useNavigate();
  const fetching = useIsFetching() > 0;
  const readOnly = variant === "public" || variant === "kiosk" || pinned;
  const canEdit = canEditProp && !readOnly;

  // Edit mode works on a draft copy; view mode renders the saved dashboard.
  const [draft, setDraft] = useState<Dashboard | null>(() =>
    params.get("edit") === "1" && canEdit ? dashboard : null,
  );
  const editing = draft !== null && canEdit;
  const current = editing ? draft : dashboard;
  // The shell's breadcrumb row (IA trail) shows the dashboard's title.
  useBreadcrumbLabel({
    routeId: dashboardsRoutes.routes.view.id,
    label: variant === "page" ? current.title : undefined,
  });
  const dirty = editing && draft !== dashboard;
  const guard = useUnsavedChangesGuard({ dirty: dirty && !deleting });

  // A global dashboard's queries each pick a system: offer the readable ones.
  const catalogClient = usePluginClient(CatalogApi);
  // Picker options: without ready data a query offers no system to pick.
  const systemsData = readyData(
    catalogClient.listSystems.useGatedQuery(
      {},
      { enabled: editing && dashboard.systemId === null },
    ),
  );
  const systems = useMemo(
    () =>
      (systemsData?.systems ?? [])
        .map((s) => ({ id: s.id, name: s.name }))
        .toSorted((a, b) => a.name.localeCompare(b.name)),
    [systemsData],
  );

  const [editingPanelId, setEditingPanelId] = useState<string | null>(null);
  /** A panel added but not yet applied: discarding the editor removes it. */
  const [pendingNewPanelId, setPendingNewPanelId] = useState<string | null>(
    null,
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [widgetPickerOpen, setWidgetPickerOpen] = useState(false);
  const confirm = useConfirm();
  const requestDelete = async () => {
    const confirmed = await confirm.confirmDelete({
      type: "dashboard",
      name: dashboard.title,
      loses: "All its panels are deleted.",
    });
    if (confirmed) onDelete?.();
  };
  const stopEditing = async () => {
    if (await guard.confirmDiscard()) exitEditing();
  };

  const viewPanelId = pinned ? undefined : readUrlState({ params }).viewPanel;
  const viewPanel =
    current.panels.find(
      (p) => p.id === viewPanelId && p.type !== DASHBOARD_WIDGET_PANEL_TYPE,
    ) ?? null;
  const editingPanel = editing
    ? (current.panels.find((p) => p.id === editingPanelId) ?? null)
    : null;
  const hasQueryPanels = current.panels.some(
    (p) => p.type !== DASHBOARD_WIDGET_PANEL_TYPE,
  );

  const setPanels = useCallback(
    (panels: Panel[]) => setDraft((d) => (d ? { ...d, panels } : d)),
    [],
  );

  const startEditing = () => setDraft(dashboard);
  const exitEditing = () => {
    setDraft(null);
    setEditingPanelId(null);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("edit");
        return next;
      },
      { replace: true },
    );
  };
  const save = () => {
    if (!draft || !dirty || saving) return;
    void onSave(draft).then(
      () => {
        guard.markSaved();
        exitEditing();
      },
      // The save says itself what went wrong; the draft stays open.
      () => {},
    );
  };

  useSaveShortcut({ onSave: save, enabled: editing && editingPanelId === null });

  const openViewer = (panelId: string | null) => {
    // Home holds several dashboards (panel ids repeat across them): open the
    // panel on its own dashboard's page instead.
    if (pinned) {
      if (panelId) {
        void navigate(
          `${resolveRoute(dashboardsRoutes.routes.view, { dashboardId: dashboard.id })}?viewPanel=${encodeURIComponent(panelId)}`,
        );
      }
      return;
    }
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (panelId) next.set("viewPanel", panelId);
      else next.delete("viewPanel");
      return next;
    });
  };

  const handleAddPanel = () => {
    // Works from view mode too ("Add your first panel" enters edit mode).
    const base = draft ?? dashboard;
    const firstDataSource = [...dataSources.values()][0];
    const type = firstDataSource
      ? suggestVisualization({ produces: firstDataSource.metadata.produces })
      : BUILTIN_VISUALIZATION_IDS.text;
    const visualization = visualizations.get(type);
    const id = newPanelId({ existing: base.panels.map((p) => p.id) });
    const panels = addPanel({
      panels: base.panels,
      panel: {
        id,
        type,
        title: "New panel",
        gridPos: visualization?.metadata.defaultSize ?? { w: 12, h: 8 },
        queries:
          firstDataSource && visualization?.metadata.acceptsQueries !== false
            ? [
                {
                  refId: "A",
                  dataSourceId: firstDataSource.metadata.id,
                  query: firstDataSource.metadata.defaultQuery({
                    systemId: dashboard.systemId ?? "",
                  }),
                  hidden: false,
                },
              ]
            : [],
        options: { ...visualization?.metadata.defaultOptions },
      },
    });
    setDraft({ ...base, panels });
    setPendingNewPanelId(id);
    setEditingPanelId(id);
  };

  const handleAddWidget = (widgetId: string) => {
    const widget = widgets.get(widgetId);
    if (!widget) return;
    const base = draft ?? dashboard;
    const id = newPanelId({ existing: base.panels.map((p) => p.id) });
    const panel = widgetPanel({
      widget,
      id,
      gridPos: { x: 0, y: 0, ...widget.defaultSize },
    });
    setDraft({ ...base, panels: addPanel({ panels: base.panels, panel }) });
    setWidgetPickerOpen(false);
  };

  // Panels named by their title (section headers) open the editor to name
  // them; other layout panels (dividers) just drop in.
  const handleAddLayout = (type: string) => {
    const visualization = visualizations.get(type);
    if (!visualization) return;
    const base = draft ?? dashboard;
    const id = newPanelId({ existing: base.panels.map((p) => p.id) });
    const { newPanelTitle } = visualization.metadata;
    const panel: Panel = {
      id,
      type,
      title: newPanelTitle === undefined ? "" : resolveText(newPanelTitle),
      gridPos: { x: 0, y: 0, ...visualization.metadata.defaultSize },
      queries: [],
      options: { ...visualization.metadata.defaultOptions },
    };
    setDraft({ ...base, panels: addPanel({ panels: base.panels, panel }) });
    if (newPanelTitle !== undefined) {
      setPendingNewPanelId(id);
      setEditingPanelId(id);
    }
  };

  const closePanelEditor = () => {
    if (draft && pendingNewPanelId) {
      setPanels(draft.panels.filter((p) => p.id !== pendingNewPanelId));
    }
    setPendingNewPanelId(null);
    setEditingPanelId(null);
  };

  const applyMeta = (meta: DashboardMeta) =>
    setDraft((d) => (d ? { ...d, ...meta } : d));
  const full = current.panels.length >= DASHBOARD_MAX_PANELS;

  // Two groups that wrap as whole units, so a narrow screen gets one clean
  // row of time controls and one of edit actions instead of a ragged mix.
  // On the dashboard's own page the shell's top bar carries the time range
  // (route `scope.time`); public views keep their own controls. A pinned
  // dashboard shows its saved range and has no toolbar.
  const timeControls = variant === "public" &&
    (hasQueryPanels || editing) && (
    <div className="flex items-center gap-2">
      <TimeRangePicker
        range={time.range}
        resolved={time.resolved}
        onChange={time.setRange}
      />
      <RefreshPicker
        refreshSeconds={time.refreshSeconds}
        onChange={time.setRefreshSeconds}
        onRefresh={time.refresh}
        fetching={fetching}
      />
    </div>
  );
  const editActions = editing ? (
    <div className="flex flex-wrap items-center gap-2">
      <AddMenu
        disabled={full}
        onAddPanel={handleAddPanel}
        onAddWidget={
          widgets.size > 0 ? () => setWidgetPickerOpen(true) : undefined
        }
        onAddSection={() => handleAddLayout(BUILTIN_VISUALIZATION_IDS.section)}
        onAddDivider={() => handleAddLayout(BUILTIN_VISUALIZATION_IDS.divider)}
      />
      <Tooltip content="Dashboard settings">
        <Button
          variant="secondary"
          size="sm"
          className="gap-1.5"
          aria-label="Settings"
          onClick={() => setSettingsOpen(true)}
        >
          <Settings2 className="h-4 w-4" />
          <span className="hidden sm:inline">Settings</span>
        </Button>
      </Tooltip>
    </div>
  ) : (
    <div className="flex flex-wrap items-center gap-2">
      {extraActions}
      {canEdit && (
        <Button
          variant="secondary"
          size="sm"
          className="gap-1.5"
          onClick={startEditing}
        >
          <ActionIcon kind="edit" />
          Edit
        </Button>
      )}
    </div>
  );
  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      {timeControls}
      {editActions}
    </div>
  );

  const body = (
    <>
      {!pinned && variant !== "kiosk" && current.tags.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {current.tags.map((tag) => (
            <Badge key={tag} variant="secondary">
              {tag}
            </Badge>
          ))}
        </div>
      )}

      {current.panels.length === 0 ? (
        <EmptyState
          icon={<LayoutDashboard className="h-10 w-10" />}
          title="This dashboard is empty"
          description={
            canEdit
              ? "Add a panel to chart health checks, metrics, logs, traces and more."
              : "Nobody has added panels yet."
          }
          actions={
            canEdit ? (
              <Button className="gap-1.5" onClick={handleAddPanel}>
                <Plus className="h-4 w-4" />
                Add your first panel
              </Button>
            ) : undefined
          }
        />
      ) : (
        <DashboardGrid
          panels={current.panels}
          systemId={dashboard.systemId}
          timeRange={time.resolved}
          onTimeRangeChange={time.setRange}
          dataSources={dataSources}
          visualizations={visualizations}
          widgets={widgets}
          editing={editing}
          onPanelsChange={setPanels}
          onView={openViewer}
          onEdit={
            canEdit
              ? (panelId) => {
                  if (!editing) startEditing();
                  setEditingPanelId(panelId);
                }
              : undefined
          }
          onDuplicate={
            editing
              ? (panelId) =>
                  setPanels(duplicatePanel({ panels: current.panels, panelId }))
              : undefined
          }
          onRemove={
            editing
              ? (panelId) =>
                  setPanels(current.panels.filter((p) => p.id !== panelId))
              : undefined
          }
        />
      )}

      {/* Full-screen panel viewer (?viewPanel=<id>, shareable). */}
      <Dialog
        open={viewPanel !== null}
        onOpenChange={(open) => !open && openViewer(null)}
      >
        <DialogContent
          size="full"
          className="flex h-[85dvh] max-h-[85dvh] w-[94vw] max-w-[94vw] flex-col overflow-hidden p-3"
        >
          <DialogTitle className="sr-only">
            {viewPanel?.title ?? "Panel"}
          </DialogTitle>
          {viewPanel && (
            // The panel measures its own box: give it the dialog's full height.
            <div className="min-h-0 flex-1">
              <DashboardPanel
                panel={viewPanel}
                systemId={dashboard.systemId}
                timeRange={time.resolved}
                onTimeRangeChange={time.setRange}
                dataSources={dataSources}
                visualizations={visualizations}
                eager
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {canEdit && (
        <>
          <PanelEditor
            panel={
              editingPanel?.type === DASHBOARD_WIDGET_PANEL_TYPE
                ? null
                : editingPanel
            }
            systemId={dashboard.systemId}
            systems={systems}
            timeRange={time.resolved}
            dataSources={dataSources}
            visualizations={visualizations}
            onClose={closePanelEditor}
            onApply={(panel) => {
              if (draft)
                setPanels(replacePanel({ panels: draft.panels, panel }));
              setPendingNewPanelId(null);
              setEditingPanelId(null);
            }}
          />
          <WidgetPickerDialog
            open={widgetPickerOpen}
            onOpenChange={setWidgetPickerOpen}
            widgets={widgets}
            placedWidgetIds={current.panels
              .filter((p) => p.type === DASHBOARD_WIDGET_PANEL_TYPE)
              .map((p) => String(p.options.widgetId ?? ""))}
            onPick={handleAddWidget}
          />
        </>
      )}

      {draft && (
        <DashboardSettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          dashboard={draft}
          onApply={applyMeta}
          onDelete={
            onDelete
              ? () => {
                  setSettingsOpen(false);
                  void requestDelete();
                }
              : undefined
          }
        />
      )}

      {editing && (
        <EditorSaveBar
          mode="edit"
          summary={["Changes the dashboard for everyone who can open it."]}
          issues={[]}
          dirty={dirty}
          pending={saving}
          onSave={save}
          onDiscard={() => setDraft(dashboard)}
          onCancel={() => void stopEditing()}
          onJump={() => {}}
        />
      )}
    </>
  );

  if (variant === "kiosk") {
    return (
      <div className="space-y-3">
        <h1 className="truncate text-xl font-bold text-foreground">
          {current.title}
        </h1>
        {body}
      </div>
    );
  }

  if (pinned) return body;

  return (
    <PageLayout
      title={current.title}
      subtitle={
        current.description ??
        (systemName
          ? `Dashboard for ${systemName}`
          : dashboard.systemId === null
            ? "Global dashboard"
            : undefined)
      }
      maxWidth="full"
      actions={actions}
    >
      {body}
    </PageLayout>
  );
};
