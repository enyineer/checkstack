import { SYSTEM_FILTER_PARAM } from "@checkstack/common";
import { z } from "zod";
import { checkTypeLabel, type HealthCheckConfiguration, type HealthCheckStrategyDto } from "@checkstack/healthcheck-common";
import {
  parsedFacetValue,
  type DataTableFacetControl,
  type DataTableFacetOption,
  type DataTableFilterState,
} from "@checkstack/ui";

/**
 * Facet definitions for the health-check overview list, plus the matching that
 * `DataTable` cannot do for itself.
 *
 * The list mixes two kinds of filter, which is why the page renders the shared
 * `DataTableFilterBar` instead of handing everything to the table:
 *
 * - Search / strategy / status are CLIENT-side - a configuration carries the
 *   name, the strategy id and `paused`, so they are full {@link DataTableFacet}s.
 * - The system filter is SERVER-side: a configuration has no system field, and
 *   the assignment lives in a separate entity. Selecting a system swaps the
 *   whole data source over to `getSystemConfigurations`, which is authorized by
 *   system READ - that is what makes the catalog's per-system "Manage health
 *   checks" link work for someone who manages the SYSTEM but holds no
 *   health-check grants (their `getConfigurations` is empty). So it is a
 *   {@link DataTableFacetControl}: a control with no row accessor, because
 *   there is nothing on the row to accessor.
 */

/**
 * Facet ids. These double as the URL parameter names and deliberately keep the
 * names the hand-rolled toolbar used (`strategy` / `status` / `system`, plus
 * `DataTable`'s own `q`), so links shared before this migration - including the
 * catalog's per-system wayfinding link - still reopen the same view.
 */
export const HEALTHCHECK_FACET_ID = {
  strategy: "strategy",
  status: "status",
  system: SYSTEM_FILTER_PARAM,
} as const;

/** Every facet id, for `useDataTableFilters`. */
export const healthCheckFacetIds = [
  HEALTHCHECK_FACET_ID.strategy,
  HEALTHCHECK_FACET_ID.status,
  HEALTHCHECK_FACET_ID.system,
];

/**
 * Status values. The list shows Active vs Paused (derived from
 * `config.paused`); there is no run-level health status on this surface.
 */
export const HealthCheckStatusFilterSchema = z.enum(["active", "paused"]);
export type HealthCheckStatusFilter = z.infer<
  typeof HealthCheckStatusFilterSchema
>;

/** A system offered by the "assigned system" control. */
export interface HealthCheckSystemOption {
  id: string;
  name: string;
}

/** What a strategy calls itself, whatever its templates are named. */
function ownName(strategy: FilterStrategy): string {
  return checkTypeLabel({ strategy: { ...strategy, templates: [] }, collectorIds: [] }) ?? "Unknown check type";
}

/** Every type name the rows of one strategy can show. */
function typeLabelsOf({
  strategy,
  configurations,
}: {
  strategy: FilterStrategy;
  configurations: ReadonlyArray<FilterConfiguration>;
}): string[] {
  const starts = (strategy.templates ?? []).map(({ collectors }) => collectors.slice(0, 1).map((item) => item.collectorId));
  const used = configurations.filter((config) => config.strategyId === strategy.id).map((config) => collectorIdsOf(config));
  const all = [...starts, ...used];
  return [
    ...new Set(
      (all.length > 0 ? all : [[]]).map(
        (collectorIds) => checkTypeLabel({ strategy, collectorIds }) ?? ownName(strategy),
      ),
    ),
  ];
}

type FilterStrategy = Pick<HealthCheckStrategyDto, "id" | "displayName" | "templates">;
type FilterConfiguration = Pick<HealthCheckConfiguration, "strategyId" | "collectors">;

function collectorIdsOf(config: FilterConfiguration): string[] {
  return (config.collectors ?? []).map((entry) => entry.collectorId);
}

/**
 * The type filter: one option for every name the Type column can show, sorted,
 * so what a reader sees in a row is what they can search for. One strategy can
 * have several names ("Website or API", "Multi-step HTTP request"). Two
 * strategies can share one: the strategy's own name then tells them apart
 * ("Website or API (HTTP or HTTPS)"), and types that still read the same are
 * one option that matches all of them.
 *
 * A link that names a whole strategy keeps working: it selects every type of it.
 */
export function strategyFilter({
  strategies,
  configurations,
  selected,
}: {
  strategies: ReadonlyArray<FilterStrategy>;
  configurations: ReadonlyArray<FilterConfiguration>;
  /** The value in the address. */
  selected?: string;
}): {
  options: DataTableFacetOption[];
  /** The option the address stands for. */
  selectedOption: string | undefined;
  /** The option a health check belongs to. */
  optionOf: (config: FilterConfiguration) => string;
} {
  const types = strategies.flatMap((strategy) =>
    typeLabelsOf({ strategy, configurations }).map((label, _index, own) => ({
      strategy,
      label,
      value: own.length === 1 ? strategy.id : `${strategy.id}:${label}`,
    })),
  );
  const uses = new Map<string, number>();
  for (const { label } of types) uses.set(label, (uses.get(label) ?? 0) + 1);

  // The first type of a name stands for every other one that reads the same.
  const valueByName = new Map<string, string>();
  const optionByType = new Map<string, string>();
  for (const { strategy, label, value } of types) {
    const own = ownName(strategy);
    const name = (uses.get(label) ?? 0) > 1 && own !== label ? `${label} (${own})` : label;
    const option = valueByName.get(name) ?? value;
    valueByName.set(name, option);
    optionByType.set(value, option);
  }
  const options = [...valueByName]
    .map(([label, value]) => ({ value, label }))
    .toSorted((a, b) => a.label.localeCompare(b.label));

  const byId = new Map(strategies.map((strategy) => [strategy.id, strategy]));
  const selectedOption = selected ? (optionByType.get(selected) ?? selected) : undefined;
  const wholeStrategy =
    selected && !optionByType.has(selected) ? byId.get(selected) : undefined;
  if (wholeStrategy) options.unshift({ value: wholeStrategy.id, label: `${ownName(wholeStrategy)} (all)` });

  return {
    options,
    selectedOption,
    optionOf: (config) => {
      const { strategyId } = config;
      if (strategyId === wholeStrategy?.id) return strategyId;
      const label = checkTypeLabel({ strategy: byId.get(strategyId), collectorIds: collectorIdsOf(config) });
      return optionByType.get(`${strategyId}:${label}`) ?? optionByType.get(strategyId) ?? strategyId;
    },
  };
}

/** Active vs paused, derived from `config.paused`. */
export const HEALTHCHECK_STATUS_OPTIONS: readonly DataTableFacetOption[] = [
  { value: "active", label: "Active" },
  { value: "paused", label: "Paused" },
];

/**
 * The server-applied system control. No row accessor: the selection narrows the
 * QUERY, so the rows that arrive are already scoped to the system.
 */
export function healthCheckSystemControl({
  systems,
}: {
  systems: HealthCheckSystemOption[];
}): DataTableFacetControl {
  return {
    id: HEALTHCHECK_FACET_ID.system,
    label: "System",
    kind: "search",
    options: systems.map((system) => ({
      value: system.id,
      label: system.name,
    })),
    triggerClassName: "md:w-52",
  };
}

/**
 * The selected system id, or `undefined` for "all systems". Parsed rather than
 * read straight off the state so a hand-edited link cannot smuggle an empty
 * string into the query input.
 */
export function selectedSystemId({
  filters,
}: {
  filters: DataTableFilterState;
}): string | undefined {
  return parsedFacetValue({
    filters,
    facetId: HEALTHCHECK_FACET_ID.system,
    schema: z.string().min(1),
  });
}

