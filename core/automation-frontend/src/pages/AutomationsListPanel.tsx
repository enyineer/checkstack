import React from "react";
import { AutomationsEmptyState } from "../components/AutomationsEmptyState";
import { useRunNames } from "./use-run-names";
import { RunStatusPill } from "./run-status-pill";
import { useNavigate, useSearchParams } from "react-router";
import { Trash, History } from "lucide-react";
import {
  usePluginClient,
  readyData,
  accessApiRef,
  useApi,
  useQueryClient,
} from "@checkstack/frontend-api";
import {
  AutomationApi,
  automationAccess,
  automationRoutes,
  automationResourceTypes,
  AutomationStatusSchema,
  type AutomationListItem as Automation,
} from "@checkstack/automation-common";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  Badge,
  StatusBadge,
  Toggle,
  DataTable,
  DataTableFilterBar,
  useDataTableFilters,
  parsedFacetValue,
  type DataTableColumn,
  type DataTableFacet,
  RowActions,
  RowAction,
  LoadingSpinner,
  NoResultsState,
  useConfirm,
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
  cn,
  Button,
  QueryBoundary,
  ClickableCard,
  DateTimeText,
} from "@checkstack/ui";
import {
  readSystemFilter,
  readSystemFilterName,
  resolveRoute,
  withoutSystemFilter,
} from "@checkstack/common";
import {
  filterAutomationsByQuery,
  groupAutomations,
  nextFoldedGroups,
} from "./automation-grouping";

/**
 * Left status-accent class for an automation's enabled/disabled state. Reuses
 * the colorblind-safe triad so the stripe encodes status by position + hue,
 * not by the toggle switch alone: an enabled automation reads `ok`, a disabled
 * one reads muted/`unknown`. Spelled out so Tailwind's JIT keeps the classes.
 */
const automationAccent = (status: Automation["status"]): string =>
  status === "enabled" ? "bg-status-ok" : "bg-status-unknown/60";

/**
 * Lists every automation the operator can see, with quick enable / disable
 * toggle and delete. Creating one starts on the Templates tab.
 *
 * Status filter, name + last-run columns, and a tiny mode badge per row.
 * Pagination defers to a "Load more" button rather than numbered pagers —
 * the most common operation here is "find the one I broke", which a
 * single sorted list of recent activity covers without a pager UX.
 */
/**
 * Cache shape of the `listAutomations` loader: the paginated wrapper around the
 * automation rows. Used to type the optimistic snapshot/patch on the toggle.
 */
/**
 * Enabled/disabled, as pills: two short options a reader benefits from seeing
 * at a glance. `value` mirrors what the server filters on, so the facet stays
 * meaningful if this list ever filters client-side.
 */
const AUTOMATION_STATUS_FACET: DataTableFacet<Automation> = {
  id: "status",
  label: "Status",
  anyLabel: "All",
  kind: "pills",
  options: [
    { value: "enabled", label: "Enabled" },
    { value: "disabled", label: "Disabled" },
  ],
  value: (automation) => automation.status,
};

type AutomationsQueryData = {
  items: Automation[];
};

const AutomationListContent: React.FC = () => {
  const client = usePluginClient(AutomationApi);
  const names = useRunNames();
  const accessApi = useApi(accessApiRef);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  // Create/page gate: whether the user may create a new automation at all
  // (global manage rule OR team-derived create capability).
  const { allowed: canCreate } = accessApi.useProcedureAccess(
    AutomationApi.contract.createAutomation,
  );

  // Filtering is server-side (it narrows the list query's input), so the table
  // itself declares no facets - the shared filter bar drives the query. The
  // state still lives in the URL, so a filtered list is shareable and survives
  // opening an automation and coming back.
  const filters = useDataTableFilters({ facetIds: [AUTOMATION_STATUS_FACET.id] });
  const statusFilter = parsedFacetValue({
    filters: filters.state,
    facetId: AUTOMATION_STATUS_FACET.id,
    schema: AutomationStatusSchema,
  });
  // `?system=` (alias `?systemId=`) narrows the list to the automations that
  // ran for that system; the system page's "View all" link sends it.
  const [searchParams, setSearchParams] = useSearchParams();
  const systemFilter = readSystemFilter({ searchParams });
  const systemFilterLabel =
    systemFilter === undefined
      ? undefined
      : readSystemFilterName({ searchParams, systemId: systemFilter });
  const confirm = useConfirm();

  // The loader input depends on the status filter, so the cache key changes
  // when the filter changes. Build the input once and derive the exact oRPC
  // query key from it so the optimistic patch addresses the same cache entry.
  // See `docs/.../frontend/optimistic-updates.md` for the query-key contract.
  const listInput = React.useMemo(
    () => ({
      limit: 100,
      offset: 0,
      ...(statusFilter === undefined ? {} : { status: statusFilter }),
      ...(systemFilter === undefined ? {} : { systemId: systemFilter }),
    }),
    [statusFilter, systemFilter],
  );

  const automationsQueryKey = React.useMemo(
    () =>
      [
        ["automation", "listAutomations"],
        { input: listInput, type: "query" },
      ] as const,
    [listInput],
  );

  const query = client.listAutomations.useGatedQuery(listInput);

  // Toggle is a cheap, low-risk per-row flip — apply the optimistic pattern so
  // the switch flips on click instead of after the round-trip:
  // 1. onMutate cancels in-flight refetches, snapshots, flips the row status.
  // 2. onError rolls back from the snapshot, then surfaces a toast.
  // 3. onSettled invalidates so server truth settles in either branch.
  // 4. No success toast — the visible switch flip IS the feedback.
  // Per-ROW mutation: one instance dispatched with each row's id, and every
  // control is gated by `canAccess(automation.id)` below. There is no single id
  // to fuse a gate onto, so this stays raw (the array-gated exception the rule
  // documents).
  // eslint-disable-next-line checkstack/prefer-gated-mutation -- per-row, gated via useResourceAccess().canAccess(id)
  const toggleMutation = client.toggleAutomation.useMutation<{
    previous: AutomationsQueryData | undefined;
  }>({
    toast: { fail: "Failed to toggle automation" },
    onMutate: async ({ id, enabled }) => {
      await queryClient.cancelQueries({ queryKey: automationsQueryKey });
      const previous =
        queryClient.getQueryData<AutomationsQueryData>(automationsQueryKey);
      if (previous) {
        queryClient.setQueryData<AutomationsQueryData>(automationsQueryKey, {
          ...previous,
          items: previous.items.map((automation) =>
            automation.id === id
              ? { ...automation, status: enabled ? "enabled" : "disabled" }
              : automation,
          ),
        });
      }
      return { previous };
    },
    onError: (_error, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(automationsQueryKey, ctx.previous);
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: automationsQueryKey });
    },
  });

  // Per-ROW mutation: dispatched with the row's id from the delete dialog, and
  // every delete control is gated by `canAccess(automation.id)` below. No single
  // id to fuse onto (the array-gated exception the rule documents).
  // eslint-disable-next-line checkstack/prefer-gated-mutation -- per-row, gated via useResourceAccess().canAccess(id)
  const deleteMutation = client.deleteAutomation.useMutation({
    toast: { ok: "Automation deleted", fail: "Failed to delete automation" },
  });
  const requestDelete = async (id: string) => {
    const name = automations.find((automation) => automation.id === id)?.name;
    const confirmed = await confirm({
      title: name ? `Delete "${name}"?` : "Delete automation?",
      description:
        "It stops running right away. Its run history is kept.",
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (confirmed) deleteMutation.mutate({ id });
  };

  // Rows for the access check and grouping; the list itself renders inside
  // the QueryBoundary below, which handles denied / error / empty.
  const items = readyData(query)?.items;
  const automations = React.useMemo(() => items ?? [], [items]);

  // Per-resource manage gate: grants ALL rows to global-manage holders, and
  // per-object grants to team-scoped users. Gate each row's toggle/delete on
  // `canAccess(automation.id)` instead of a single global bool.
  const { canAccess } = accessApi.useResourceAccess({
    accessRule: automationAccess.manage,
    objectType: automationResourceTypes.automation,
    resourceIds: automations.map((a) => a.id),
  });

  // Collapsible sections, sorted alphabetically with "Ungrouped" last.
  // Search narrows BEFORE grouping, so a match inside a collapsed group still
  // surfaces and groups left with nothing simply disappear. Debounced: a fast
  // typist should not re-group a long list on every keystroke.
  const matchedAutomations = React.useMemo(
    () =>
      filterAutomationsByQuery({
        automations,
        query: filters.debounced.query,
      }),
    [automations, filters.debounced.query],
  );

  const groups = React.useMemo(
    () => groupAutomations({ automations: matchedAutomations }),
    [matchedAutomations],
  );
  // Every section starts expanded; the sections the USER folded are kept by
  // key, independent of the data: a refetch or a filter change that rebuilds
  // the group list never reopens a folded section, and a section that newly
  // appears starts expanded.
  const allGroupKeys = React.useMemo(() => groups.map((g) => g.key), [groups]);
  const [foldedGroups, setFoldedGroups] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const openGroups = React.useMemo(
    () => allGroupKeys.filter((key) => !foldedGroups.has(key)),
    [allGroupKeys, foldedGroups],
  );
  const onOpenGroupsChange = React.useCallback(
    (open: string[]) =>
      setFoldedGroups((previous) =>
        nextFoldedGroups({ folded: previous, groupKeys: allGroupKeys, open }),
      ),
    [allGroupKeys],
  );

  const columns: DataTableColumn<Automation>[] = [
    {
      id: "status",
      header: "",
      // Fits the on/off switch plus the left accent padding.
      width: "5rem",
      cellClassName: "relative pl-4",
      cell: (automation) => (
        <>
          {/* Status accent: enabled/disabled by position + hue, not toggle alone. */}
          <span
            className={cn(
              "absolute inset-y-0 left-0 w-1",
              automationAccent(automation.status),
            )}
            aria-hidden
          />
          <div>
            {canAccess(automation.id) ? (
              <Toggle
                checked={automation.status === "enabled"}
                onCheckedChange={(enabled) =>
                  toggleMutation.mutate({
                    id: automation.id,
                    enabled,
                  })
                }
                aria-label={
                  automation.status === "enabled"
                    ? "Disable automation"
                    : "Enable automation"
                }
              />
            ) : (
              <StatusBadge
                status={automation.status === "enabled" ? "up" : "neutral"}
                label={automation.status}
              />
            )}
          </div>
        </>
      ),
    },
    {
      id: "name",
      header: "Name",
      sortValue: (automation) => automation.name,
      cell: (automation) => (
        <div className="flex flex-col gap-0.5">
          <span className="font-semibold text-foreground">
            {automation.name}
          </span>
          <NeedsAttention automation={automation} />
          {automation.description && (
            <span className="text-xs text-muted-foreground">
              {automation.description}
            </span>
          )}
        </div>
      ),
    },
    {
      id: "triggers",
      width: "14rem",
      priority: "low",
      header: "Triggers",
      cell: (automation) => (
        <div className="flex flex-wrap gap-1">
          {automation.definition.triggers.slice(0, 3).map((trigger, index) => (
            <Badge
              key={`${trigger.event}-${index}`}
              variant="outline"
              className="text-[10px] font-normal text-muted-foreground"
            >
              {names.triggerName(trigger.event)}
            </Badge>
          ))}
          {automation.definition.triggers.length > 3 && (
            <Badge
              variant="outline"
              className="text-[10px] font-normal text-muted-foreground"
            >
              +{automation.definition.triggers.length - 3}
            </Badge>
          )}
        </div>
      ),
    },
    {
      id: "lastRun",
      width: "11rem",
      header: "Last run",
      sortValue: (automation) =>
        automation.lastRun ? new Date(automation.lastRun.startedAt).getTime() : 0,
      cell: (automation) => <LastRunCell lastRun={automation.lastRun} />,
    },
    {
      id: "updated",
      width: "9rem",
      priority: "low",
      header: "Updated",
      sortValue: (automation) => new Date(automation.updatedAt).getTime(),
      cell: (automation) => (
        <DateTimeText value={automation.updatedAt} className="text-xs text-muted-foreground" />
      ),
    },
    {
      id: "actions",
      header: "Actions",
      width: "6rem",
      headClassName: "text-right",
      cellClassName: "text-right",
      // The row opens the automation; the DataTable leaves clicks on these
      // controls (own-control guard) alone, so no stopPropagation wrapper.
      cell: (automation) => (
        <RowActions>
          <RowAction
            icon={History}
            label="View runs"
            onClick={() =>
              navigate(
                resolveRoute(automationRoutes.routes.runs, {
                  automationId: automation.id,
                }),
              )
            }
          />
          {canAccess(automation.id) && (
            <RowAction
              icon={Trash}
              label="Delete automation"
              tone="destructive"
              onClick={() => void requestDelete(automation.id)}
            />
          )}
        </RowActions>
      ),
    },
  ];

  const renderMobileCard = (automation: Automation) => (
    <ClickableCard
      key={automation.id}
      label={`Open ${automation.name}`}
      className="group relative overflow-hidden rounded-md border border-border bg-surface p-4 hover:border-border-strong"
      onActivate={() =>
        navigate(
          resolveRoute(automationRoutes.routes.edit, {
            automationId: automation.id,
          }),
        )
      }
    >
      {/* Status accent: enabled/disabled by position + hue, not toggle alone. */}
      <span
        className={cn(
          "absolute inset-y-0 left-0 w-1",
          automationAccent(automation.status),
        )}
        aria-hidden
      />
      <div className="flex items-start justify-between gap-2 pl-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm font-semibold text-foreground">
            {automation.name}
          </span>
          {automation.description && (
            <span className="truncate text-xs text-muted-foreground">
              {automation.description}
            </span>
          )}
          <NeedsAttention automation={automation} />
        </div>
        <div>
          {canAccess(automation.id) ? (
            <Toggle
              checked={automation.status === "enabled"}
              onCheckedChange={(enabled) =>
                toggleMutation.mutate({
                  id: automation.id,
                  enabled,
                })
              }
              aria-label={
                automation.status === "enabled"
                  ? "Disable automation"
                  : "Enable automation"
              }
            />
          ) : (
            <StatusBadge
              status={automation.status === "enabled" ? "up" : "neutral"}
              label={automation.status}
            />
          )}
        </div>
      </div>
      <div className="mt-2 pl-2">
        <LastRunCell lastRun={automation.lastRun} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1 pl-2">
        {automation.definition.triggers.slice(0, 3).map((trigger, index) => (
          <Badge
            key={`${trigger.event}-${index}`}
            variant="outline"
            className="text-[10px] font-normal text-muted-foreground"
          >
            {names.triggerName(trigger.event)}
          </Badge>
        ))}
        {automation.definition.triggers.length > 3 && (
          <Badge
            variant="outline"
            className="text-[10px] font-normal text-muted-foreground"
          >
            +{automation.definition.triggers.length - 3}
          </Badge>
        )}
        <Badge variant="secondary" className="text-[10px]">
          {automation.definition.mode}
        </Badge>
      </div>
      <div className="mt-1 pl-2 text-xs text-muted-foreground">
        Updated{" "}
        <DateTimeText value={automation.updatedAt} />
      </div>
      <div className="mt-3 pl-2">
        <RowActions>
          <RowAction
            icon={History}
            label="View runs"
            onClick={() =>
              navigate(
                resolveRoute(automationRoutes.routes.runs, {
                  automationId: automation.id,
                }),
              )
            }
          />
          {canAccess(automation.id) && (
            <RowAction
              icon={Trash}
              label="Delete automation"
              tone="destructive"
              onClick={() => void requestDelete(automation.id)}
            />
          )}
        </RowActions>
      </div>
    </ClickableCard>
  );

  return (
    <>
      <Card>
        <CardHeader className="border-b">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-base">All automations</CardTitle>
            <DataTableFilterBar
              filters={filters.state}
              onFiltersChange={filters.setState}
              facets={[AUTOMATION_STATUS_FACET]}
              // The list groups into several tables, so there is no single one
              // to search; the status facet is the whole control here.
              searchable={false}
              className="md:justify-end"
            />
          </div>
        </CardHeader>
        {systemFilter && (
          <div className="flex items-center gap-2 border-b border-border px-4 py-2 text-sm">
            <span className="text-muted-foreground">
              Automations that ran for
            </span>
            <span className="font-medium">
              {systemFilterLabel}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                setSearchParams(withoutSystemFilter({ searchParams }), {
                  replace: true,
                })
              }
            >
              Show all automations
            </Button>
          </div>
        )}
        <CardContent className="p-0">
          <QueryBoundary
            query={query}
            resource="automations"
            loading={<div className="p-6">
              <LoadingSpinner />
            </div>}
            empty={({ scope }) => (
              <AutomationsEmptyState
                systemFilter={Boolean(systemFilter)}
                canCreate={canCreate}
                scope={scope}
              />
            )}
            isEmpty={(data) => data.items.length === 0}
          >
            {() => groups.length === 0 ? (
              <NoResultsState resource="automations" embedded onClear={filters.clear} />
            ) : (<Accordion
              type="multiple"
              value={openGroups}
              onValueChange={onOpenGroupsChange}
              className="w-full"
            >
              {groups.map((group) => (
                <AccordionItem
                  key={group.key}
                  value={group.key}
                  className="last:border-b-0"
                >
                  <AccordionTrigger className="px-4">
                    <span className="flex items-center gap-2">
                      <span
                        className={
                          group.ungrouped
                            ? "text-muted-foreground"
                            : undefined
                        }
                      >
                        {group.label}
                      </span>
                      <Badge variant="secondary" className="text-[10px]">
                        {group.items.length}
                      </Badge>
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="px-0 pb-0">
                    <DataTable
                      noun={{ singular: "automation", plural: "automations" }}
                      data={group.items}
                      columns={columns}
                      getRowId={(automation) => automation.id}
                      searchable={false}
                      // Nested inside the page's opaque Card, so the default
                      // bg-card surface would create a panel-in-panel; the
                      // enclosing Card already provides the opaque background.
                      surface={false}
                      // One table per group: a fixed layout keeps the columns
                      // aligned across groups instead of sizing to each
                      // group's own contents.
                      fixedLayout
                      onRowClick={(automation) =>
                        navigate(
                          resolveRoute(automationRoutes.routes.edit, {
                            automationId: automation.id,
                          }),
                        )
                      }
                      getRowProps={() => ({
                        className:
                          "relative transition-colors hover:bg-surface-inset",
                      })}
                      renderMobileCard={renderMobileCard}
                    />
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>)}
          </QueryBoundary>
        </CardContent>
      </Card>
    </>
  );
};

/**
 * The Automations tab of the Automations page: every automation the caller can
 * see, grouped, with enable / disable and delete. The page gates the surface.
 */
export const AutomationsListPanel = AutomationListContent;

/**
 * The automation's most recent run at a glance: status pill + when, with the
 * error as a tooltip - so a failing automation stands out in the list.
 */
/**
 * A stored automation that cannot run as written (it names something that no
 * longer exists): says so in the list, with the reason, without opening it.
 */
export const NeedsAttention: React.FC<{ automation: Automation }> = ({ automation }) => {
  const reasons = automation.needsAttention?.reasons;
  if (!reasons || reasons.length === 0) return null;
  return (
    <span className="flex flex-col gap-0.5" title={reasons.join("\n")}>
      <StatusBadge status="degraded" label="Needs attention" />
      <span className="text-xs text-muted-foreground">{reasons[0]}</span>
    </span>
  );
};

const LastRunCell: React.FC<{ lastRun: Automation["lastRun"] }> = ({ lastRun }) => {
  if (!lastRun) {
    return <span className="text-xs text-muted-foreground">Never run</span>;
  }
  return (
    <div className="flex items-center gap-2" title={lastRun.errorMessage}>
      <RunStatusPill status={lastRun.status} />
      <DateTimeText value={lastRun.startedAt} className="text-xs text-muted-foreground" />
    </div>
  );
};
