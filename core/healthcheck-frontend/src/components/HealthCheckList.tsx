import React from "react";
import { Link } from "react-router";
import {
  HealthCheckConfiguration,
  HealthCheckStrategyDto,
  checkTypeLabel,
  scheduleLabel,
  healthCheckAccess,
  healthCheckResourceTypes,
  healthCheckTarget,
  healthcheckRoutes,
} from "@checkstack/healthcheck-common";
import { followRef } from "@checkstack/notification-common";
import {
  FollowButton,
  FollowStatesProvider,
} from "@checkstack/notification-frontend";
import { STATUS_RANK, STATUS_WORD, resolveRoute } from "@checkstack/common";
import { accessApiRef, useApi } from "@checkstack/frontend-api";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Skeleton,
  DataTable,
  type DataTableColumn,
  type DataTableFacetControl,
  type DataTableFilterState,
  RowActions,
  RowAction,
  Card,
  StatusGlyph,
} from "@checkstack/ui";
import { Trash, Edit, Pause, Play } from "lucide-react";
import { useProvenanceLocks } from "@checkstack/gitops-frontend";
import {
  HEALTHCHECK_SEARCH_PLACEHOLDER,
  HEALTHCHECK_STATUS_OPTIONS,
  strategyFilterOptions,
} from "./healthCheckFacets";
import {
  checkRowKind,
  type CheckRollup,
} from "../pages/healthChecksIndex.logic";

interface HealthCheckListProps {
  /** The FULL row set. The table filters; do not pre-filter this. */
  configurations: HealthCheckConfiguration[];
  strategies: HealthCheckStrategyDto[];
  onEdit: (config: HealthCheckConfiguration) => void;
  onDelete: (id: string) => void;
  onPause?: (id: string) => void;
  onResume?: (id: string) => void;
  /** Controlled filter state (URL-backed), so the page can read it. */
  filters: DataTableFilterState;
  onFiltersChange: (next: DataTableFilterState) => void;
  onClearFilters: () => void;
  /**
   * Dimensions no column owns - here the assigned SYSTEM, which is applied
   * server-side by swapping the data source, so it has no row accessor.
   */
  facets?: ReadonlyArray<DataTableFacetControl>;
  /** Shown when the filters leave no rows. */
  noResultsState?: React.ReactNode;
  /**
   * Per-check status rollup (worst over the systems it runs on, in the
   * selected environment). Missing entries render as No data.
   */
  rollups?: ReadonlyMap<string, CheckRollup>;
}

export const HealthCheckList: React.FC<HealthCheckListProps> = ({
  configurations,
  strategies,
  onEdit,
  onDelete,
  onPause,
  onResume,
  filters,
  onFiltersChange,
  onClearFilters,
  facets,
  noResultsState,
  rollups,
}) => {
  const accessApi = useApi(accessApiRef);
  // Per-resource action gate: ORs the global manage rule with a team grant on
  // each specific configuration, so team-scoped managers see row actions only
  // for the checks they own while global managers see them for all.
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: healthCheckAccess.configuration.manage,
    objectType: healthCheckResourceTypes.configuration,
    resourceIds: configurations.map((c) => c.id),
  });
  // Pause / resume is an OPERATE action: the operate rule (held globally, or
  // implied by manage) or a team grant on the check. Gated separately so a
  // Responder sees Pause / Resume without Edit / Delete.
  const { canAccess: canOperate } = accessApi.useResourceAccess({
    accessRule: healthCheckAccess.configuration.operate,
    objectType: healthCheckResourceTypes.configuration,
    resourceIds: configurations.map((c) => c.id),
  });
  // One bulk provenance query for every row; `getLock` is a plain lookup safe
  // to call from column cell renderers (which cannot call hooks).
  const { getLock } = useProvenanceLocks();

  // One follow-state request for every row's Follow button (rows read it from
  // the provider instead of each fetching their own).
  const followItems = React.useMemo(
    () => configurations.map((c) => followRef(healthCheckTarget, c.id)),
    [configurations],
  );

  // One display name per type (the chip the user picked), shared with the editor.
  const getStrategyName = (config: HealthCheckConfiguration) =>
    checkTypeLabel({
      strategy: strategies.find((s) => s.id === config.strategyId),
      collectorIds: (config.collectors ?? []).map((entry) => entry.collectorId),
    }) ?? "Unknown check type";

  const rowKind = (config: HealthCheckConfiguration) =>
    checkRowKind({ paused: config.paused, rollup: rollups?.get(config.id) });

  const columns: DataTableColumn<HealthCheckConfiguration>[] = [
    {
      id: "health",
      header: "Status",
      sortValue: (config) => STATUS_RANK[rowKind(config)],
      cell: (config) => {
        const kind = rowKind(config);
        return (
          <span className="inline-flex items-center gap-2 whitespace-nowrap">
            <StatusGlyph status={kind} />
            {STATUS_WORD[kind]}
          </span>
        );
      },
    },
    {
      id: "name",
      header: "Name",
      cellClassName: "font-medium",
      sortValue: (config) => config.name,
      searchValue: (config) => config.name,
      cell: (config) =>
        canAccess(config.id) ? (
          <Link
            to={resolveRoute(healthcheckRoutes.routes.edit, {
              configId: config.id,
            })}
            className="text-foreground hover:underline"
          >
            {config.name}
          </Link>
        ) : (
          config.name
        ),
    },
    {
      id: "strategy",
      header: "Type",
      sortValue: (config) => getStrategyName(config),
      // Options come from the strategy registry, so a newly installed strategy
      // appears without a second list to maintain.
      filterValue: (config) => config.strategyId,
      filterOptions: strategyFilterOptions({ strategies }),
      filterAnyLabel: "All types",
      cellClassName: "text-muted-foreground",
      cell: (config) => getStrategyName(config),
    },
    {
      // Keeps the `status` facet id (URL `?status=active|paused`): the
      // schedule column is where running vs paused is stated.
      id: "status",
      header: "Schedule",
      sortValue: (config) => (config.paused ? -1 : config.intervalSeconds),
      filterValue: (config) => (config.paused ? "paused" : "active"),
      filterOptions: HEALTHCHECK_STATUS_OPTIONS,
      filterAnyLabel: "Active and paused",
      cellClassName: "whitespace-nowrap tabular-nums text-muted-foreground",
      cell: (config) =>
        scheduleLabel({ intervalSeconds: config.intervalSeconds, paused: config.paused }),
    },
    {
      id: "systems",
      header: "Systems",
      headClassName: "numeric",
      sortValue: (config) => rollups?.get(config.id)?.systemCount ?? 0,
      cellClassName: "numeric text-muted-foreground",
      cell: (config) => rollups?.get(config.id)?.systemCount ?? 0,
    },
    {
      id: "actions",
      header: "",
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (config) => (
        <HealthCheckActionButtons
          config={config}
          isLocked={
            getLock({ kind: "Healthcheck", entityId: config.id }).isLocked
          }
          onEdit={onEdit}
          onDelete={onDelete}
          onPause={onPause}
          onResume={onResume}
          canManage={canAccess(config.id)}
          canOperate={canOperate(config.id)}
        />
      ),
    },
  ];

  return (
    <FollowStatesProvider items={followItems}>
    <DataTable
      data={configurations}
      columns={columns}
      getRowId={(config) => config.id}
      // The Name/Strategy/Status columns declare their own search and filters;
      // the assigned-system control comes in via `facets` because it has no row
      // to read (it is applied server-side).
      facets={facets}
      filters={filters}
      onFiltersChange={onFiltersChange}
      onClearFilters={onClearFilters}
      searchPlaceholder={HEALTHCHECK_SEARCH_PLACEHOLDER}
      // Alphabetical by name: the list used to be sorted before it reached the
      // table, and a stable reading order beats insertion order here.
      defaultSort={{ columnId: "name", direction: "asc" }}
      noResultsState={noResultsState}
      renderMobileCard={(config) => (
        <HealthCheckMobileCard
          config={config}
          kind={rowKind(config)}
          strategyName={getStrategyName(config)}
          isLocked={
            getLock({ kind: "Healthcheck", entityId: config.id }).isLocked
          }
          onEdit={onEdit}
          onDelete={onDelete}
          onPause={onPause}
          onResume={onResume}
          canManage={canAccess(config.id)}
          canOperate={canOperate(config.id)}
        />
      )}
    />
    </FollowStatesProvider>
  );
};

interface HealthCheckListSkeletonProps {
  /**
   * Number of placeholder rows to render. Defaults to 4 so the skeleton
   * roughly matches a typical first-page configuration list.
   */
  rows?: number;
}

/**
 * HealthCheckListSkeleton mirrors the shape of {@link HealthCheckList} so
 * the page doesn't jump on load. Renders the same table chrome with
 * `Skeleton` placeholders in each cell on desktop, and a stacked card
 * skeleton on mobile to mirror the {@link HealthCheckList} mobile cards.
 */
export const HealthCheckListSkeleton: React.FC<
  HealthCheckListSkeletonProps
> = ({ rows = 4 }) => {
  return (
    <>
      <div className="hidden rounded-md border bg-card sm:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Status</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Schedule</TableHead>
              <TableHead className="text-right" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: rows }, (_, index) => (
              <TableRow key={index}>
                <TableCell>
                  <Skeleton className="h-4 w-16" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-32" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-24" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-16" />
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Skeleton className="h-7 w-7" />
                    <Skeleton className="h-7 w-7" />
                    <Skeleton className="h-7 w-7" />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-col gap-2 sm:hidden">
        {Array.from({ length: rows }, (_, index) => (
          <Card key={index} className="p-3">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-4 w-16" />
            </div>
            <div className="mt-2 flex items-center gap-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-3 w-12" />
            </div>
            <div className="mt-3 flex justify-end gap-1">
              <Skeleton className="h-7 w-7" />
              <Skeleton className="h-7 w-7" />
              <Skeleton className="h-7 w-7" />
            </div>
          </Card>
        ))}
      </div>
    </>
  );
};

interface HealthCheckMobileCardProps {
  config: HealthCheckConfiguration;
  kind: ReturnType<typeof checkRowKind>;
  strategyName: string;
  isLocked: boolean;
  onEdit: (config: HealthCheckConfiguration) => void;
  onDelete: (id: string) => void;
  onPause?: (id: string) => void;
  onResume?: (id: string) => void;
  canManage: boolean;
  canOperate: boolean;
}

const HealthCheckMobileCard: React.FC<HealthCheckMobileCardProps> = ({
  config,
  kind,
  strategyName,
  isLocked,
  onEdit,
  onDelete,
  onPause,
  onResume,
  canManage,
  canOperate,
}) => (
  <div className="rounded-md border border-border bg-card p-3">
    <div className="flex items-start justify-between gap-2">
      <span className="truncate font-medium text-foreground">
        {config.name}
      </span>
      <span className="inline-flex shrink-0 items-center gap-2 text-sm">
        <StatusGlyph status={kind} />
        {STATUS_WORD[kind]}
      </span>
    </div>
    <div className="mt-1 text-xs text-muted-foreground">
      {strategyName} &middot;{" "}
      {scheduleLabel({ intervalSeconds: config.intervalSeconds, paused: config.paused }).toLowerCase()}
    </div>
    <div className="mt-3 flex justify-end gap-2">
      <HealthCheckActionButtons
        config={config}
        isLocked={isLocked}
        onEdit={onEdit}
        onDelete={onDelete}
        onPause={onPause}
        onResume={onResume}
        canManage={canManage}
        canOperate={canOperate}
      />
    </div>
  </div>
);

interface HealthCheckActionButtonsProps {
  config: HealthCheckConfiguration;
  isLocked: boolean;
  onEdit: (config: HealthCheckConfiguration) => void;
  onDelete: (id: string) => void;
  onPause?: (id: string) => void;
  onResume?: (id: string) => void;
  canManage: boolean;
  canOperate: boolean;
}

const HealthCheckActionButtons: React.FC<HealthCheckActionButtonsProps> = ({
  config,
  isLocked,
  onEdit,
  onDelete,
  onPause,
  onResume,
  canManage,
  canOperate,
}) => (
  <RowActions>
    <FollowButton
      target={healthCheckTarget}
      resourceKey={config.id}
      label={config.name}
      compact
    />
    {canOperate &&
      onPause &&
      onResume &&
      (config.paused ? (
        <RowAction
          icon={Play}
          label="Resume"
          onClick={() => onResume(config.id)}
          title={isLocked ? "Managed by GitOps" : "Resume health check"}
          disabled={isLocked}
        />
      ) : (
        <RowAction
          icon={Pause}
          label="Pause"
          onClick={() => onPause(config.id)}
          title={isLocked ? "Managed by GitOps" : "Pause health check"}
          disabled={isLocked}
        />
      ))}
    {canManage && (
      <RowAction
        icon={Edit}
        label="Edit configuration"
        onClick={() => onEdit(config)}
        title={
          isLocked
            ? "View configuration (Managed by GitOps)"
            : "Edit configuration"
        }
      />
    )}
    {canManage && (
      <RowAction
        icon={Trash}
        label="Delete configuration"
        tone="destructive"
        onClick={() => onDelete(config.id)}
        disabled={isLocked}
        title={isLocked ? "Managed by GitOps" : "Delete configuration"}
      />
    )}
  </RowActions>
);
