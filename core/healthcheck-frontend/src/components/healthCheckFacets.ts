import { SYSTEM_FILTER_PARAM } from "@checkstack/common";
import { z } from "zod";
import { checkTypeLabel, type HealthCheckStrategyDto } from "@checkstack/healthcheck-common";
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

/**
 * The type filter's options, from the strategy registry, sorted by name, and
 * the option each type belongs to. Two types can carry the same label: the
 * type's own name then tells them apart ("Website or API (HTTP or HTTPS)");
 * types that still read the same are one option that matches all of them,
 * because a reader could not choose between two equal lines.
 */
export function strategyFilter({
  strategies,
}: {
  strategies: ReadonlyArray<Pick<HealthCheckStrategyDto, "id" | "displayName" | "templates">>;
}): { options: DataTableFacetOption[]; optionOf: (strategyId: string) => string } {
  const named = strategies.map((strategy) => ({
    strategy,
    label: checkTypeLabel({ strategy, collectorIds: [] }) ?? "Unknown check type",
  }));
  const uses = new Map<string, number>();
  for (const { label } of named) uses.set(label, (uses.get(label) ?? 0) + 1);

  const valueByLabel = new Map<string, string>();
  const valueById = new Map<string, string>();
  for (const { strategy, label } of named) {
    const full =
      (uses.get(label) ?? 0) > 1 && strategy.displayName !== label
        ? `${label} (${strategy.displayName})`
        : label;
    const shared = valueByLabel.get(full);
    // The first type of a label stands for every other one that reads the same.
    const value = shared === undefined ? strategy.id : shared;
    valueByLabel.set(full, value);
    valueById.set(strategy.id, value);
  }
  return {
    options: [...valueByLabel]
      .map(([label, value]) => ({ value, label }))
      .toSorted((a, b) => a.label.localeCompare(b.label)),
    optionOf: (strategyId) => valueById.get(strategyId) ?? strategyId,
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

