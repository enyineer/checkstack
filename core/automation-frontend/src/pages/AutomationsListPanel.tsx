import React from "react";
import { AutomationsEmptyState } from "../components/AutomationsEmptyState";
import { useRunNames } from "./use-run-names";
import { RunStatusPill } from "./run-status-pill";
import { useNavigate, useSearchParams } from "react-router";
import { History } from "lucide-react";
import {
  usePluginClient,
  readyData,
  accessApiRef,
  useApi,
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
  Badge,
  StatusBadge,
  Toggle,
  DataTable,
  DataTableFilterBar,
  useDataTableFilters,
  parsedFacetValue,
  type DataTableFacet,
  type ListColumns,
  LoadingSpinner,
  NoResultsState,
  useConfirm,
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
  Button,
  QueryBoundary,
  DateTimeText,
  timeColumn,
} from "@checkstack/ui";
import {
  readSystemFilter,
  readSystemFilterName,
  resolveRoute,
  withoutSystemFilter,
  doneText,
} from "@checkstack/common";
import {
  filterAutomationsByQuery,
  groupAutomations,
  nextFoldedGroups,
} from "./automation-grouping";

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
  kind: "pills",
  options: [
    { value: "enabled", label: "Enabled" },
    { value: "disabled", label: "Disabled" },
  ],
  value: (automation) => automation.status,
};

const AutomationListContent: React.FC = () => {
  const navigate = useNavigate();
  const client = usePluginClient(AutomationApi);
  const names = useRunNames();
  const accessApi = useApi(accessApiRef);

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

  const query = client.listAutomations.useGatedQuery(listInput);
  const cachedList = client.listAutomations.useCachedRead(listInput);

  // Toggle is a cheap, low-risk per-row flip — apply the optimistic pattern so
  // the switch flips on click instead of after the round-trip:
  // 1. onMutate flips the row status in the cached list.
  // 2. onError undoes that, and the toast says why.
  // 3. onSettled invalidates so server truth settles in either branch.
  // 4. No success toast — the visible switch flip IS the feedback.
  // Per-ROW mutation: one instance dispatched with each row's id, and every
  // control is gated by `canAccess(automation.id)` below. There is no single id
  // to fuse a gate onto, so this stays raw (the array-gated exception the rule
  // documents).
  // eslint-disable-next-line checkstack/prefer-gated-mutation -- per-row, gated via useResourceAccess().canAccess(id)
  const toggleMutation = client.toggleAutomation.useMutation({
    toast: { fail: "Could not turn the automation on or off" },
    onMutate: async ({ id, enabled }) => ({
      undo: await cachedList.patch((list) => ({
        ...list,
        items: list.items.map((automation) =>
          automation.id === id
            ? { ...automation, status: enabled ? "enabled" : "disabled" }
            : automation,
        ),
      })),
    }),
    onError: (_error, _vars, ctx) => ctx?.undo(),
    onSettled: () => void cachedList.invalidate(),
  });

  // Per-ROW mutation: dispatched with the row's id from the delete dialog, and
  // every delete control is gated by `canAccess(automation.id)` below. No single
  // id to fuse onto (the array-gated exception the rule documents).
  // eslint-disable-next-line checkstack/prefer-gated-mutation -- per-row, gated via useResourceAccess().canAccess(id)
  const deleteMutation = client.deleteAutomation.useMutation({
    toast: { ok: doneText({ thing: "Automation", done: "deleted" }), fail: "Could not delete the automation" },
  });
  const requestDelete = async (id: string) => {
    const name = automations.find((automation) => automation.id === id)?.name;
    const confirmed = await confirm.confirmDelete({
      type: "automation",
      name: name ?? "this automation",
      loses: "It stops running right away. Its past runs are kept.",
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

  const columns: ListColumns<Automation> = {
    status: {
      width: "7rem",
      // Enabled sorts before disabled.
      sortValue: (automation) => (automation.status === "enabled" ? 0 : 1),
      cell: (automation) =>
        canAccess(automation.id) ? (
          <Toggle
            checked={automation.status === "enabled"}
            onCheckedChange={(enabled) =>
              toggleMutation.mutate({
                id: automation.id,
                enabled,
              })
            }
            ariaLabel={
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
        ),
    },
    name: {
      text: (automation) => automation.name,
      to: (automation) =>
        resolveRoute(automationRoutes.routes.edit, {
          automationId: automation.id,
        }),
      description: (automation) => (
        <>
          <NeedsAttention automation={automation} />
          {automation.description}
        </>
      ),
    },
    facts: [
      {
        id: "triggers",
        header: "Triggers",
        priority: "medium",
        card: true,
        width: "12rem",
        cell: (automation) => (
          <div className="flex flex-wrap gap-1">
            {automation.definition.triggers.slice(0, 3).map((trigger, index) => (
              <Badge
                key={`${trigger.event}-${index}`}
                variant="outline"
                className="text-xs font-normal text-muted-foreground"
              >
                {names.triggerName(trigger.event)}
              </Badge>
            ))}
            {automation.definition.triggers.length > 3 && (
              <Badge
                variant="outline"
                className="text-xs font-normal text-muted-foreground"
              >
                +{automation.definition.triggers.length - 3}
              </Badge>
            )}
            <Badge variant="secondary" className="text-xs">
              {automation.definition.mode}
            </Badge>
          </div>
        ),
      },
      {
        id: "lastRun",
        header: "Last run",
        priority: "high",
        card: true,
        width: "11rem",
        sortValue: (automation) =>
          automation.lastRun ? new Date(automation.lastRun.startedAt).getTime() : 0,
        cell: (automation) => <LastRunCell lastRun={automation.lastRun} />,
      },
      timeColumn<Automation>({
        id: "updated",
        header: "Updated",
        value: (automation) => automation.updatedAt,
        priority: "low",
        card: true,
        width: "9rem",
      }),
    ],
    // The name opens the automation; the row's own controls open its runs and
    // delete it.
    actions: (automation) => ({
      primary: {
        label: "View runs",
        icon: History,
        to: resolveRoute(automationRoutes.routes.runs, {
          automationId: automation.id,
        }),
      },
      more: canAccess(automation.id)
        ? [{ kind: "delete", onClick: () => void requestDelete(automation.id) }]
        : undefined,
    }),
  };

  return (
    <div className="space-y-4">
      <DataTableFilterBar
        filters={filters.state}
        onFiltersChange={filters.setState}
        facets={[AUTOMATION_STATUS_FACET]}
        noun={{ singular: "automation", plural: "automations" }}
        // The list groups into several tables, so there is no single one
        // to search; the status facet is the whole control here.
        searchable={false}
      />
      {systemFilter && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">
            Automations that ran for
          </span>
          <span className="font-medium">{systemFilterLabel}</span>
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
      <QueryBoundary
        query={query}
        resource="automations"
        loading={
          <div className="p-6">
            <LoadingSpinner />
          </div>
        }
        empty={({ scope }) => (
          <AutomationsEmptyState
            systemFilter={Boolean(systemFilter)}
            canCreate={canCreate}
            scope={scope}
          />
        )}
        isEmpty={(data) => data.items.length === 0}
      >
        {() =>
          groups.length === 0 ? (
            <NoResultsState resource="automations" onClear={filters.clear} />
          ) : (
            <Accordion
              mode="multiple"
              value={openGroups}
              onValueChange={onOpenGroupsChange}
              className="w-full overflow-hidden rounded-lg border border-border bg-card"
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
                      <Badge variant="secondary" className="text-xs">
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
                      onRowClick={(automation) =>
                        void navigate(
                          resolveRoute(automationRoutes.routes.edit, {
                            automationId: automation.id,
                          }),
                        )
                      }
                      searchable={false}
                      // Nested inside the accordion's own opaque frame, so the
                      // default bg-card surface would create a panel-in-panel.
                      surface={false}
                      // One table per group: a fixed layout keeps the columns
                      // aligned across groups instead of sizing to each
                      // group's own contents.
                      fixedLayout
                    />
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          )
        }
      </QueryBoundary>
    </div>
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
