import React, { useEffect, useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
  wrapInSuspense,
} from "@checkstack/frontend-api";
import { SloApi } from "../api";
import { FollowButton } from "@checkstack/notification-frontend";
import {
  SLO_DIGEST_RESOURCE,
  sloAccess,
  sloDigestTarget,
  sloResourceTypes,
  sloRoutes,
  pluginMetadata as sloPluginMetadata,
  type SloObjective,
} from "@checkstack/slo-common";
import { CatalogApi, catalogRoutes } from "@checkstack/catalog-common";
import {
  APP_DOC_SLUGS,
  docsPath,
  readSystemFilter,
  systemFilterHref,
  withoutSystemFilter,
  resolveRoute,
} from "@checkstack/common";
import { TipBanner } from "@checkstack/tips-frontend";
import {
  Button,
  useConfirm,
  DataTable,
  EmptyState,
  ListEmptyState,
  LoadingSpinner,
  PageLayout,
  RowAction,
  RowActions,
  SloScale,
  StatusGlyph,
  type DataTableColumn,
  HIDDEN_SYSTEM_LABEL,
  resolveSystemLabel,
  QueryBoundary,
} from "@checkstack/ui";
import { Edit2, Plus, Target, Trash} from "lucide-react";
import { MilestoneFeed } from "../components/MilestoneFeed";
import {
  describeMeasures,
  describeObjective,
  sloIdentity,
} from "../components/sloDisplay.logic";
import { useCheckNames } from "../useCheckNames";
import {
  compareSloRows,
  sloRowView,
  type SloRowView,
} from "./sloIndex.logic";

const DOCS_SLO = docsPath(APP_DOC_SLUGS.slo);

interface SloRow {
  objective: SloObjective;
  view: SloRowView;
  systemName: string;
  /** What the SLO measures: a check name or "Overall availability". */
  measures: string;
  /** Readable identity used in dialogs and labels. */
  identity: string;
}

/**
 * Monitors > SLOs. One table for everyone: status, system, objective, the
 * error budget ruler and the burn rate. Create, edit and delete render only
 * for callers the contract authorizes (create via `createObjective`'s gate,
 * edit/delete per row via the objective's manage grant). `?system=<id>`
 * narrows to one system. New and Edit open the full-page editor
 * (`/slos/new`, `/slos/:sloId/edit`); the old `?action=create` link
 * (bookmarks, `/slos/config` redirects) forwards to `/slos/new`.
 */
const SlosPageContent: React.FC = () => {
  const sloClient = usePluginClient(SloApi);
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const [searchParams, setSearchParams] = useSearchParams();
  const systemFilter = readSystemFilter({ searchParams });

  const { allowed: canCreate } = accessApi.useProcedureAccess(
    SloApi.contract.createObjective,
  );
  // The weekly digest names every objective, so only global SLO readers may
  // follow it (the backend enforces the same rule).
  const { allowed: canFollowDigest } = accessApi.useGateAccess({
    anyRule: [sloAccess.slo.read, sloAccess.slo.manage],
  });

  const objectivesQuery = sloClient.listObjectives.useGatedQuery({});
  // Rows are rendered only inside the QueryBoundary's ready branch; outside it
  // the list only feeds the per-row access check (neutral when not ready).
  const objectivesData = readyData(objectivesQuery);
  const objectives = useMemo(
    () => objectivesData?.objectives ?? [],
    [objectivesData],
  );
  // System names only label rows: without them a row shows the hidden-system
  // label, so a failed or denied systems read never empties the table.
  const systemsData = readyData(catalogClient.listSystems.useGatedQuery({}));
  const systems = useMemo(() => systemsData?.systems ?? [], [systemsData]);
  const checkNames = useCheckNames();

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
      .map((item) => {
        const systemName =
          names.get(item.objective.systemId) ?? HIDDEN_SYSTEM_LABEL;
        const measures = describeMeasures({
          healthCheckConfigurationId: item.objective.healthCheckConfigurationId,
          checkName: checkNames.get(
            item.objective.healthCheckConfigurationId ?? "",
          ),
        });
        return {
          objective: item.objective,
          view: sloRowView({ status: item.status }),
          systemName,
          measures,
          identity: sloIdentity({
            systemName,
            measures,
            target: item.objective.target,
            windowDays: item.objective.windowDays,
          }),
        };
      })
      .toSorted((a, b) => compareSloRows({ a, b }));
  }, [objectives, systems, systemFilter, checkNames]);

  const confirm = useConfirm();
  const navigate = useNavigate();

  /** The new-SLO editor, with the page's system filter preselected. */
  const createHref = systemFilter
    ? systemFilterHref({ route: sloRoutes.routes.create, systemId: systemFilter })
    : resolveRoute(sloRoutes.routes.create);

  // ?action=create (old /slos/config links and bookmarks): the editor is a
  // page now, so forward there.
  const wantsCreate = searchParams.get("action") === "create";
  useEffect(() => {
    if (wantsCreate) void navigate(createHref, { replace: true });
  }, [wantsCreate, createHref, navigate]);

  const deleteMutation = sloClient.deleteObjective.useMutation({
    toast: { ok: "SLO deleted", fail: "Failed to delete SLO" },
  });
  const requestDelete = async ({ id, identity }: { id: string; identity: string }) => {
    const confirmed = await confirm({
      title: "Delete SLO",
      description: `Delete the SLO for ${identity}? Its history is deleted too. This cannot be undone.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (confirmed) deleteMutation.mutate({ id });
  };

  const openCreate = () => void navigate(createHref);

  const rowActions = (row: SloRow) =>
    canAccess(row.objective.id) ? (
      <RowActions>
        <RowAction
          icon={Edit2}
          label={`Edit SLO for ${row.identity}`}
          onClick={() =>
            void navigate(
              resolveRoute(sloRoutes.routes.edit, { sloId: row.objective.id }),
            )
          }
        />
        <RowAction
          icon={Trash}
          label={`Delete SLO for ${row.identity}`}
          tone="destructive"
          onClick={() =>
            void requestDelete({ id: row.objective.id, identity: row.identity })
          }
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
          className="text-link hover:underline"
        >
          {row.systemName}
        </Link>
      ),
    },
    {
      id: "measures",
      header: "Measures",
      sortValue: (row) => row.measures,
      searchValue: (row) => row.measures,
      cell: (row) => <span className="text-foreground">{row.measures}</span>,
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
          className="numeric text-foreground hover:underline"
        >
          {describeObjective({
            target: row.objective.target,
            windowDays: row.objective.windowDays,
          })}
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
      header: (
        <span title="How fast the error budget is being used. 1x uses it up exactly at the end of the window.">
          Burn rate
        </span>
      ),
      cell: (row) => (
        <span className="font-mono text-sm numeric">
          {row.view.burnRateText}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      width: "6rem",
      cell: rowActions,
    },
  ];

  return (
    <PageLayout
      title="SLOs"
      subtitle="Reliability targets and how much error budget each has left"
      actions={
        canFollowDigest ? (
          <FollowButton
            target={sloDigestTarget}
            resourceKey={SLO_DIGEST_RESOURCE.key}
            label="SLO digest"
          />
        ) : undefined
      }
      // Hidden while the empty list's own "New SLO" is on screen.
      createAction={
        canCreate ? (
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" />
            New SLO
          </Button>
        ) : undefined
      }
    >
      {/* The empty state already explains what an SLO is. */}
      {rows.length > 0 && (
        <TipBanner
          plugin={sloPluginMetadata}
          id="config.intro"
          gate={{ open: "Explains the concept; suggests no action." }}
          title="What an SLO does"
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
      )}
      {systemFilter && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">System</span>
          <span className="font-medium">
            {resolveSystemLabel({ systems, systemId: systemFilter })}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearchParams(withoutSystemFilter({ searchParams }), {
                replace: true,
              });
            }}
          >
            Show all systems
          </Button>
        </div>
      )}
      <QueryBoundary
        query={objectivesQuery}
        resource="SLOs"
        loading={
          <div className="flex justify-center p-12">
            <LoadingSpinner />
          </div>
        }
      >
        {() => (
        <DataTable
          data={rows}
          columns={columns}
          getRowId={(row) => row.objective.id}
          searchable={rows.length > 0}
          searchPlaceholder="Search SLOs..."
          emptyState={
            <EmptyState
              ownsCreateAction
              icon={<Target className="h-10 w-10" />}
              title="No SLOs yet"
              description="An SLO (service level objective) is a reliability target for a system, such as healthy 99.9% of the time over 30 days. Checkstack tracks how much downtime is left from your health check history."
              actions={
                canCreate ? (
                  <Button onClick={openCreate}>
                    <Plus className="h-4 w-4" />
                    New SLO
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
                <span className="truncate font-medium">{row.systemName}</span>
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
                {row.measures} ·{" "}
                {describeObjective({
                  target: row.objective.target,
                  windowDays: row.objective.windowDays,
                })}{" "}
                · burn rate {row.view.burnRateText}
              </div>
              <div className="mt-2">{rowActions(row)}</div>
            </div>
          )}
        />
        )}
      </QueryBoundary>

      {objectives.length > 0 && <MilestoneFeed />}
    </PageLayout>
  );
};

export const SlosPage = wrapInSuspense(SlosPageContent);
