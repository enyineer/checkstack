import React from "react";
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
  Badge,
  DataTable,
  type ListColumns,
  type DataTableFacetControl,
  type DataTableFilterState,
  type RowActionSet,
  Card,
  cn,
  linkClass,
  timeColumn,
  withFacetValue,
} from "@checkstack/ui";
import { Pause, Play } from "lucide-react";
import { Link } from "react-router";
import { catalogRoutes } from "@checkstack/catalog-common";
import { GIT_MANAGED_LABEL, GIT_MANAGED_REASON, useProvenanceLocks } from "@checkstack/gitops-frontend";
import {
  HEALTHCHECK_STATUS_OPTIONS,
  HEALTHCHECK_FACET_ID,
  strategyFilter,
} from "./healthCheckFacets";
import {
  checkRowKind,
  systemsCell,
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
  /**
   * Per-check status rollup (worst over the systems it runs on, in the
   * selected environment). Missing entries render as No data.
   */
  rollups?: ReadonlyMap<string, CheckRollup>;
  /** Why each failing check fails, by check id; a check without one shows its status alone. */
  reasons?: ReadonlyMap<string, string>;
  /** id -> name, for a check that runs on one system. */
  systemNames: ReadonlyMap<string, string>;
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
  rollups,
  reasons,
  systemNames,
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

  // A link may name any of the types an option stands for, or a whole strategy.
  const selectedType = filters.facets[HEALTHCHECK_FACET_ID.strategy];
  const types = React.useMemo(
    () => strategyFilter({ strategies, configurations, selected: selectedType }),
    [strategies, configurations, selectedType],
  );
  const shownFilters = types.selectedOption
    ? withFacetValue(filters, HEALTHCHECK_FACET_ID.strategy, types.selectedOption)
    : filters;

  const rowKind = (config: HealthCheckConfiguration) =>
    checkRowKind({ paused: config.paused, rollup: rollups?.get(config.id) });

  const columns: ListColumns<HealthCheckConfiguration> = {
    status: {
      id: "health",
      value: (config) => {
        const kind = rowKind(config);
        return { status: kind, word: STATUS_WORD[kind] };
      },
      sortValue: (config) => STATUS_RANK[rowKind(config)],
    },
    name: {
      text: (config) => config.name,
      // Together the columns fit a 1280 px screen, so the type stays visible there.
      width: "13rem",
      description: (config) => {
        const reason = config.paused ? undefined : reasons?.get(config.id);
        return reason ? (
          <span className="line-clamp-4 whitespace-normal text-foreground [overflow-wrap:anywhere]" title={reason}>
            {reason}
          </span>
        ) : undefined;
      },
      // Only someone who may open the editor gets the link.
      to: (config) =>
        canAccess(config.id)
          ? resolveRoute(healthcheckRoutes.routes.edit, { configId: config.id })
          : undefined,
      badge: (config) =>
        getLock({ kind: "Healthcheck", entityId: config.id }).isLocked ? (
          <Badge variant="outline">{GIT_MANAGED_LABEL}</Badge>
        ) : undefined,
    },
    facts: [
      {
        id: "systems",
        header: "Systems",
        priority: "medium",
        card: true,
        width: "8rem",
        sortValue: (config) => rollups?.get(config.id)?.systemIds.length ?? 0,
        cell: (config) => {
          const { text, systemId } = systemsCell({
            systemIds: rollups?.get(config.id)?.systemIds ?? [],
            systemNames,
          });
          return systemId ? (
            <Link
              to={resolveRoute(catalogRoutes.routes.systemDetail, { systemId })}
              className={cn(linkClass, "line-clamp-2")}
              title={text}
            >
              {text}
            </Link>
          ) : (
            <span className="text-muted-foreground">{text}</span>
          );
        },
      },
      timeColumn<HealthCheckConfiguration>({
        id: "lastRun",
        header: "Last run",
        width: "7rem",
        value: (config) => rollups?.get(config.id)?.lastRunAt,
      }),
      {
        // Keeps the `status` facet id (URL `?status=active|paused`): the
        // schedule column is where running vs paused is stated.
        id: "status",
        header: "Schedule",
        priority: "high",
        card: true,
        width: "8rem",
        sortValue: (config) => (config.paused ? -1 : config.intervalSeconds),
        filterValue: (config) => (config.paused ? "paused" : "active"),
        filterOptions: HEALTHCHECK_STATUS_OPTIONS,
        cell: (config) => (
          <span className="whitespace-nowrap tabular-nums text-muted-foreground">
            {scheduleLabel({
              intervalSeconds: config.intervalSeconds,
              paused: config.paused,
            })}
          </span>
        ),
      },
      {
        id: "strategy",
        header: "Type",
        priority: "low",
        card: true,
        width: "9rem",
        sortValue: (config) => getStrategyName(config),
        // Options come from the strategy registry, so a newly installed
        // strategy appears without a second list to maintain.
        filterValue: (config) => types.optionOf(config),
        filterOptions: types.options,
        filterKind: "search",
        cell: (config) => (
          <span className="text-muted-foreground">{getStrategyName(config)}</span>
        ),
      },
    ],
    actions: (config) => {
      const controls = (
        <FollowButton
          target={healthCheckTarget}
          resourceKey={config.id}
          label={config.name}
          compact
        />
      );
      const actions = healthCheckActions({
        config,
        isLocked: getLock({ kind: "Healthcheck", entityId: config.id }).isLocked,
        onEdit,
        onDelete,
        onPause,
        onResume,
        canManage: canAccess(config.id),
        canOperate: canOperate(config.id),
      });
      return { ...actions, controls };
    },
  };

  return (
    <FollowStatesProvider items={followItems}>
    <DataTable
      noun={{ singular: "health check", plural: "health checks" }}
      data={configurations}
      columns={columns}
      getRowId={(config) => config.id}
      // The Type and Schedule columns declare their own filters; the
      // assigned-system control comes in via `facets` because it has no row
      // to read (it is applied server-side).
      facets={facets}
      filters={shownFilters}
      onFiltersChange={onFiltersChange}
      onClearFilters={onClearFilters}
      // Alphabetical by name: the list used to be sorted before it reached the
      // table, and a stable reading order beats insertion order here.
      defaultSort={{ columnId: "name", direction: "asc" }}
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
              <TableHead className="text-right">
                <span className="sr-only">Actions</span>
              </TableHead>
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

interface HealthCheckActionsInput {
  config: HealthCheckConfiguration;
  isLocked: boolean;
  onEdit: (config: HealthCheckConfiguration) => void;
  onDelete: (id: string) => void;
  onPause?: (id: string) => void;
  onResume?: (id: string) => void;
  canManage: boolean;
  canOperate: boolean;
}

/** What the caller may do with one check; each action on its own gate. */
export const healthCheckActions = ({
  config,
  isLocked,
  onEdit,
  onDelete,
  onPause,
  onResume,
  canManage,
  canOperate,
}: HealthCheckActionsInput): RowActionSet => {
  const lockedReason = isLocked ? GIT_MANAGED_REASON : undefined;
  const edit = canManage
    ? ({ kind: "edit", onClick: () => onEdit(config) } as const)
    : undefined;
  const pauseOrResume =
    canOperate && onPause && onResume
      ? config.paused
        ? ({
            label: "Resume",
            icon: Play,
            disabledReason: lockedReason,
            onClick: () => onResume(config.id),
          } as const)
        : ({
            label: "Pause",
            icon: Pause,
            disabledReason: lockedReason,
            onClick: () => onPause(config.id),
          } as const)
      : undefined;
  const remove = canManage
    ? ({
        kind: "delete",
        disabledReason: lockedReason,
        onClick: () => onDelete(config.id),
      } as const)
    : undefined;
  return {
    primary: edit ?? pauseOrResume,
    more: [edit ? pauseOrResume : undefined, remove].filter(
      (action) => action !== undefined,
    ),
  };
};
