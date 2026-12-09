import React, { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  accessApiRef,
  useApi,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { SloApi } from "../api";
import {
  sloAccess,
  sloResourceTypes,
  sloRoutes,
  pluginMetadata as sloPluginMetadata,
  type SloObjective,
} from "@checkstack/slo-common";
import { CatalogApi, catalogRoutes } from "@checkstack/catalog-common";
import { APP_DOC_SLUGS, docsPath, resolveRoute } from "@checkstack/common";
import { TipBanner } from "@checkstack/tips-frontend";
import {
  Button,
  ConfirmationModal,
  DataTable,
  EmptyState,
  ListEmptyState,
  LoadingSpinner,
  PageLayout,
  QueryErrorState,
  RowAction,
  RowActions,
  SloScale,
  StatusGlyph,
  type DataTableColumn,
  toastError,
  toastSuccess,
  useToast,
  HIDDEN_SYSTEM_LABEL,
  resolveSystemLabel,
} from "@checkstack/ui";
import { Edit2, Plus, Trash2 } from "lucide-react";
import { SloEditor } from "../components/SloEditor";
import { MilestoneFeed } from "../components/MilestoneFeed";
import {
  compareSloRows,
  sloRowView,
  systemFilterFromSearch,
  type SloRowView,
} from "./sloIndex.logic";

const DOCS_SLO = docsPath(APP_DOC_SLUGS.slo);

interface SloRow {
  objective: SloObjective;
  view: SloRowView;
  systemName: string;
}

/**
 * Monitors > SLOs. One table for everyone: status, system, objective, the
 * error budget ruler and the burn rate. Create, edit and delete render only
 * for callers the contract authorizes (create via `createObjective`'s gate,
 * edit/delete per row via the objective's manage grant). `?system=<id>`
 * narrows to one system; `?action=create` opens the editor.
 */
const SlosPageContent: React.FC = () => {
  const sloClient = usePluginClient(SloApi);
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const systemFilter = systemFilterFromSearch({ searchParams });

  const { allowed: canCreate } = accessApi.useProcedureAccess(
    SloApi.contract.createObjective,
  );

  const objectivesQuery = sloClient.listObjectives.useQuery({});
  const systemsQuery = catalogClient.listSystems.useQuery({});
  const objectives = useMemo(
    () => objectivesQuery.data?.objectives ?? [],
    [objectivesQuery.data],
  );
  const systems = useMemo(
    () => systemsQuery.data?.systems ?? [],
    [systemsQuery.data],
  );

  const { canAccess } = accessApi.useResourceAccess({
    accessRule: sloAccess.slo.manage,
    objectType: sloResourceTypes.slo,
    resourceIds: objectives.map((item) => item.objective.id),
  });

  const rows = useMemo<SloRow[]>(() => {
    const names = new Map(systems.map((system) => [system.id, system.name]));
    return objectives
      .filter(
        (item) =>
          systemFilter === undefined ||
          item.objective.systemId === systemFilter,
      )
      .map((item) => ({
        objective: item.objective,
        view: sloRowView({ status: item.status }),
        systemName: names.get(item.objective.systemId) ?? HIDDEN_SYSTEM_LABEL,
      }))
      .toSorted((a, b) => compareSloRows({ a, b }));
  }, [objectives, systems, systemFilter]);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<SloObjective | undefined>();
  const [deleteId, setDeleteId] = useState<string | undefined>();

  // ?action=create (command palette, old /slos/config links).
  useEffect(() => {
    if (searchParams.get("action") === "create" && canCreate) {
      setEditing(undefined);
      setEditorOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete("action");
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, canCreate, setSearchParams]);

  const deleteMutation = sloClient.deleteObjective.useMutation({
    onSuccess: () => {
      toastSuccess(toast, "SLO deleted");
      setDeleteId(undefined);
    },
    onError: (error) => toastError(toast, "Failed to delete SLO", error),
  });

  const openCreate = () => {
    setEditing(undefined);
    setEditorOpen(true);
  };

  const rowActions = (row: SloRow) =>
    canAccess(row.objective.id) ? (
      <RowActions>
        <RowAction
          icon={Edit2}
          label={`Edit SLO for ${row.systemName}`}
          onClick={() => {
            setEditing(row.objective);
            setEditorOpen(true);
          }}
        />
        <RowAction
          icon={Trash2}
          label={`Delete SLO for ${row.systemName}`}
          tone="destructive"
          onClick={() => setDeleteId(row.objective.id)}
        />
      </RowActions>
    ) : null;

  const columns: DataTableColumn<SloRow>[] = [
    {
      id: "status",
      header: "Status",
      sortValue: (row) => row.view.word,
      cell: (row) => (
        <span className="inline-flex items-center gap-2 whitespace-nowrap">
          <StatusGlyph status={row.view.kind} />
          {row.view.word}
        </span>
      ),
    },
    {
      id: "system",
      header: "System",
      sortValue: (row) => row.systemName,
      searchValue: (row) => row.systemName,
      cell: (row) => (
        <Link
          to={resolveRoute(catalogRoutes.routes.systemDetail, {
            systemId: row.objective.systemId,
          })}
          className="font-mono text-link hover:underline"
        >
          {row.systemName}
        </Link>
      ),
    },
    {
      id: "objective",
      header: "Objective",
      sortValue: (row) => row.objective.target,
      cell: (row) => (
        <Link
          to={resolveRoute(sloRoutes.routes.detail, {
            sloId: row.objective.id,
          })}
          className="font-mono numeric text-foreground hover:underline"
        >
          {row.objective.target}% over {row.objective.windowDays}d
        </Link>
      ),
    },
    {
      id: "budget",
      header: "Error budget left",
      sortValue: (row) => row.view.remainingPercent ?? -1,
      cell: (row) => (
        <div className="flex min-w-40 items-center gap-3">
          <SloScale
            remainingPercent={row.view.remainingPercent}
            status={row.view.kind}
            className="flex-1"
          />
          <span className="w-10 text-right font-mono text-xs numeric">
            {row.view.remainingPercent === null
              ? "-"
              : `${Math.round(row.view.remainingPercent)}%`}
          </span>
        </div>
      ),
    },
    {
      id: "burn",
      header: "Burn rate",
      cell: (row) => (
        <span className="font-mono text-sm numeric">
          {row.view.burnRateText}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      headClassName: "w-24",
      cell: rowActions,
    },
  ];

  const loading = objectivesQuery.isLoading || systemsQuery.isLoading;

  return (
    <PageLayout
      title="SLOs"
      subtitle="Reliability targets and how much error budget each has left"
      actions={
        canCreate ? (
          <Button onClick={openCreate}>
            <Plus className="mr-2 h-4 w-4" />
            Create SLO
          </Button>
        ) : undefined
      }
    >
      <TipBanner
        plugin={sloPluginMetadata}
        id="config.intro"
        gate={{ open: "Explains the concept; suggests no action." }}
        title="What an SLO does here"
        description={
          <>
            An SLO is a reliability target for a system, for example healthy
            99.9% of the time over 30 days. Checkstack measures it from your
            health check history and tracks the error budget.{" "}
            <a
              href={DOCS_SLO}
              target="_blank"
              rel="noreferrer"
              className="text-link underline-offset-2 hover:underline"
            >
              Learn more
            </a>
          </>
        }
      />
      {systemFilter && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">System</span>
          <span className="font-mono">
            {resolveSystemLabel({ systems, systemId: systemFilter })}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              next.delete("system");
              next.delete("systemId");
              setSearchParams(next, { replace: true });
            }}
          >
            Show all systems
          </Button>
        </div>
      )}
      {loading ? (
        <div className="flex justify-center p-12">
          <LoadingSpinner />
        </div>
      ) : objectivesQuery.isError ? (
        <QueryErrorState
          error={objectivesQuery.error}
          onRetry={() => void objectivesQuery.refetch()}
          resource="SLOs"
        />
      ) : (
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(row) => row.objective.id}
          searchPlaceholder="Search SLOs..."
          emptyState={
            <EmptyState
              title="No SLOs yet"
              description="An SLO turns uptime into a target you hold a system to, such as healthy 99.9% of the time over 30 days. Checkstack tracks the error budget from your health check history."
              actions={
                canCreate ? (
                  <Button variant="outline" onClick={openCreate}>
                    <Plus className="mr-2 h-4 w-4" />
                    Create your first SLO
                  </Button>
                ) : undefined
              }
            />
          }
          noResultsState={
            <ListEmptyState
              resource="SLOs"
              description="No SLOs match your search."
            />
          }
          renderMobileCard={(row) => (
            <div className="rounded-md border border-border bg-card p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate font-mono">{row.systemName}</span>
                <span className="inline-flex items-center gap-2 text-sm">
                  <StatusGlyph status={row.view.kind} />
                  {row.view.word}
                </span>
              </div>
              <div className="mt-2">
                <SloScale
                  remainingPercent={row.view.remainingPercent}
                  status={row.view.kind}
                />
              </div>
              <div className="mt-2 text-xs text-muted-foreground">
                {row.objective.target}% over {row.objective.windowDays}d · burn{" "}
                {row.view.burnRateText}
              </div>
              <div className="mt-2">{rowActions(row)}</div>
            </div>
          )}
        />
      )}

      {objectives.length > 0 && <MilestoneFeed />}

      <SloEditor
        open={editorOpen}
        onOpenChange={setEditorOpen}
        objective={editing}
        systems={systems}
        onSave={() => setEditorOpen(false)}
      />
      <ConfirmationModal
        isOpen={deleteId !== undefined}
        onClose={() => setDeleteId(undefined)}
        title="Delete SLO"
        message="Delete this SLO? Its downtime events and daily snapshots are deleted too. This cannot be undone."
        confirmText="Delete"
        variant="danger"
        onConfirm={() => {
          if (deleteId) deleteMutation.mutate({ id: deleteId });
        }}
        isLoading={deleteMutation.isPending}
      />
    </PageLayout>
  );
};

export const SlosPage = wrapInSuspense(SlosPageContent);
