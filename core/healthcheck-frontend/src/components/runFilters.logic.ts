import { RESULT_VERDICT_WORD, SYSTEM_FILTER_PARAM } from "@checkstack/common";
import { z } from "zod";
import type { HealthCheckStatus } from "@checkstack/healthcheck-common";
import {
  parsedFacetValue,
  type DataTableFacetControl,
  type DataTableFilterState,
  type DateRange,
} from "@checkstack/ui";

/**
 * Status + source filters for the run-history surfaces (the history detail page
 * and the health-check drawer).
 *
 * All are applied by the SERVER - the selection goes into `getHistory` /
 * `getDetailedHistory` (status, source, and on the history page the verdict
 * split and the failing rule), which page through the matching runs - so they are
 * {@link DataTableFacetControl}s with no row accessor: the rows that come back
 * are already narrowed, and a client-side re-application would only be able to
 * filter the page in hand.
 *
 * This module owns the mapping from a facet selection to the query input, which
 * is where the one piece of real logic lives (the coarse "failing" bucket).
 */

/** Facet ids, doubling as URL parameter names where the surface persists them. */
export const RUN_FACET_ID = {
  status: "status",
  source: "source",
  rule: "rule",
  check: "check",
  system: SYSTEM_FILTER_PARAM,
} as const;

/** Every run-filter id, for `useDataTableFilters`. */
export const runFacetIds = Object.values(RUN_FACET_ID);

/**
 * Status values a link can carry. `healthy`, `degraded` and `unhealthy` are
 * stored statuses; `failed` (a rule failed) and `transport` (the probe could
 * not complete) split `unhealthy` by verdict; `failing` is the pre-1.0 coarse
 * "anything not green" bucket, still honored so old links keep working.
 */
export const RunStatusFilterSchema = z.enum([
  "healthy",
  "degraded",
  "unhealthy",
  "failed",
  "transport",
  "failing",
]);
export type RunStatusFilter = z.infer<typeof RunStatusFilterSchema>;

const RUN_STATUS_BUCKETS: Record<RunStatusFilter, HealthCheckStatus[]> = {
  healthy: ["healthy"],
  degraded: ["degraded"],
  unhealthy: ["unhealthy"],
  failed: ["unhealthy"],
  transport: ["unhealthy"],
  failing: ["degraded", "unhealthy"],
};

/**
 * Verdict pills of the run history page, where runs carry their result so a
 * transport failure can be told from a failed rule. Colored, because on a
 * health surface the status hue IS the vocabulary; degraded is amber.
 */
export const runVerdictControl: DataTableFacetControl = {
  id: RUN_FACET_ID.status,
  label: "Result",
  kind: "pills",
  options: [
    { value: "healthy", label: RESULT_VERDICT_WORD.passed, status: "up" },
    { value: "degraded", label: RESULT_VERDICT_WORD.degraded, status: "degraded" },
    { value: "failed", label: RESULT_VERDICT_WORD.failed, status: "down" },
    { value: "transport", label: RESULT_VERDICT_WORD.transportFailure, status: "down" },
  ],
};

/**
 * Status pills for surfaces whose run list has no result payload (the
 * drawer's public history): the three stored statuses.
 */
export const runStatusControl: DataTableFacetControl = {
  id: RUN_FACET_ID.status,
  label: "Result",
  kind: "pills",
  options: [
    { value: "healthy", label: RESULT_VERDICT_WORD.passed, status: "up" },
    { value: "degraded", label: RESULT_VERDICT_WORD.degraded, status: "degraded" },
    { value: "unhealthy", label: RESULT_VERDICT_WORD.failed, status: "down" },
  ],
};

/**
 * The failing-rule control, its options built from the rules failing on the
 * loaded page (`ruleFilterOptions`); the selection itself filters on the
 * server. A selection that arrives on a link but is not on this page stays
 * offered, so it is visible and clearable.
 */
export function runRuleControl({
  rules,
  selected,
}: {
  rules: ReadonlyArray<{ key: string; text: string; count: number }>;
  selected?: string;
}): DataTableFacetControl {
  const options = rules.map((rule) => ({ value: rule.key, label: `${rule.text} (${rule.count})` }));
  if (selected && !options.some((option) => option.value === selected)) {
    options.unshift({ value: selected, label: "Selected rule (not on this page)" });
  }
  return {
    id: RUN_FACET_ID.rule,
    label: "Failing rule",
    kind: "select",
    options,
    triggerClassName: "md:w-64",
    ...(options.length === 0
      ? { disabled: true, disabledReason: "No rule failed in the loaded runs." }
      : {}),
  };
}

/** A satellite offered by the source control. */
export interface RunSourceSatellite {
  id: string;
  name: string;
}

/**
 * Where a run executed (its location): the local core, or one of the
 * registered satellites. The option list is per-deployment, so the control is
 * built rather than declared.
 */
export function runSourceControl({
  satellites,
}: {
  satellites: RunSourceSatellite[];
}): DataTableFacetControl {
  return {
    id: RUN_FACET_ID.source,
    label: "Location",
    options: [
      { value: "local", label: "Local" },
      ...satellites.map((satellite) => ({
        value: satellite.id,
        label: satellite.name,
      })),
    ],
  };
}

/**
 * The check and the system a run belongs to, for a list across checks. Both
 * are applied by the server; the lists are long, so they are searchable.
 */
export function runSubjectControl({
  id,
  label,
  subjects,
}: {
  id: typeof RUN_FACET_ID.check | typeof RUN_FACET_ID.system;
  label: string;
  subjects: ReadonlyArray<{ id: string; name: string }>;
}): DataTableFacetControl {
  return {
    id,
    label,
    kind: "search",
    options: subjects
      .map((subject) => ({ value: subject.id, label: subject.name }))
      .toSorted((a, b) => a.label.localeCompare(b.label)),
  };
}

/** The `configurationId` / `systemId` query inputs for the current selection. */
export function runSubjectFilterInput({
  filters,
}: {
  filters: DataTableFilterState;
}): { configurationId?: string; systemId?: string } {
  const read = (facetId: string) =>
    parsedFacetValue({ filters, facetId, schema: z.string().min(1).max(200) });
  const configurationId = read(RUN_FACET_ID.check);
  const systemId = read(RUN_FACET_ID.system);
  return { ...(configurationId ? { configurationId } : {}), ...(systemId ? { systemId } : {}) };
}

const near = (x: Date, y: Date): boolean => Math.abs(x.getTime() - y.getTime()) < 60_000;

/**
 * Whether the time range is still the one the page opened with. Picking the
 * same preset again computes it anew a moment later, so equal means "within a
 * minute".
 */
export function isSameRange({ a, b }: { a: DateRange; b: DateRange }): boolean {
  return near(a.startDate, b.startDate) && near(a.endDate, b.endDate);
}

/** The selected bucket, or `undefined` for "every status". */
export function selectedRunStatus({
  filters,
}: {
  filters: DataTableFilterState;
}): RunStatusFilter | undefined {
  return parsedFacetValue({
    filters,
    facetId: RUN_FACET_ID.status,
    schema: RunStatusFilterSchema,
  });
}

/**
 * The `statusFilter` query input for the current selection. `undefined` leaves
 * the query unconstrained, which is NOT the same as an empty array (that would
 * match no run at all).
 */
export function runStatusFilterInput({
  filters,
}: {
  filters: DataTableFilterState;
}): HealthCheckStatus[] | undefined {
  const selected = selectedRunStatus({ filters });
  return selected === undefined ? undefined : RUN_STATUS_BUCKETS[selected];
}

/**
 * The verdict and failing-rule query inputs of `getDetailedHistory`: the
 * verdict split of `unhealthy` (`transport` = the probe could not complete,
 * `failed` = a rule failed) and the failing rule's key. Both are applied in
 * SQL on the server, so `total` and every page reflect them.
 */
export function runServerFilterInput({
  filters,
}: {
  filters: DataTableFilterState;
}): { verdictFilter?: "failed" | "transport"; failingRuleKey?: string } {
  const status = selectedRunStatus({ filters });
  const failingRuleKey = parsedFacetValue({
    filters,
    facetId: RUN_FACET_ID.rule,
    schema: z.string().min(1).max(2000),
  });
  return {
    ...(status === "transport" || status === "failed" ? { verdictFilter: status } : {}),
    ...(failingRuleKey ? { failingRuleKey } : {}),
  };
}

/**
 * The `sourceFilter` query input: `"local"` for the core, a satellite id, or
 * `undefined` for every source. Parsed, so a hand-edited link cannot smuggle an
 * empty string into the request.
 */
export function runSourceFilterInput({
  filters,
}: {
  filters: DataTableFilterState;
}): string | undefined {
  return parsedFacetValue({
    filters,
    facetId: RUN_FACET_ID.source,
    schema: z.string().min(1),
  });
}
