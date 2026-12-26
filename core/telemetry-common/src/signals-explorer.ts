import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import { createSlot, type SlotOrdering } from "@checkstack/frontend-api";
import {
  defineAccessRule,
  resolveRoute,
  type AccessRule,
  type Gate,
  type Text,
} from "@checkstack/common";
import type { StreamScopeInput } from "./multi-stream";
import { telemetryRoutes } from "./routes";

/**
 * The Signals explorer (`/signals/:kind`): one page under Explore that reads
 * logs, metrics and traces ACROSS streams. The platform owns the shell (tabs,
 * filter chips, URL state, the "Open as query" button); each stream plugin
 * contributes one tab through {@link SignalsExplorerTabSlot}. The telemetry
 * platform never imports a stream plugin, so a new signal kind is just a new
 * filler.
 *
 * Every piece of explorer state lives in the URL so a view is shareable and the
 * back button works. The global scope parameters (`env`, `from`, `to`,
 * `refresh`) are owned by the shell's global scope and are preserved untouched
 * by the codec below.
 */

/** URL base of the explorer (derived from the route, never hand-written). */
export const SIGNALS_EXPLORER_BASE_PATH = resolveRoute(telemetryRoutes.routes.signals);

/** A tab kind is a lower-case slug (`logs`, `metrics`, `traces`, ...). */
export const SignalKindSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,31}$/, "Signal kind must be a lower-case slug");

/** The filter keys every tab may honor. A tab declares the subset it supports. */
export const SIGNALS_FILTER_KEYS = [
  "system",
  "stream",
  "service",
  "level",
  "q",
  "pattern",
  "trace",
  "metric",
  "status",
] as const;

export type SignalsFilterKey = (typeof SIGNALS_FILTER_KEYS)[number];

/** Keys that may hold several values (repeated URL params). */
const MULTI_VALUE_KEYS: ReadonlySet<SignalsFilterKey> = new Set([
  "system",
  "stream",
  "level",
]);

/** Upper bound of values per multi-value key (mirrors the backend scope cap). */
export const MAX_SIGNALS_FILTER_VALUES = 50;
/** Upper bound of a single free-text value. */
const MAX_FILTER_VALUE_LENGTH = 500;

/**
 * Explorer filters. Multi-value keys are arrays; the rest are optional single
 * strings. Unknown keys never reach a tab.
 */
export const SignalsFiltersSchema = z.object({
  system: z.array(z.string()).default([]),
  stream: z.array(z.string()).default([]),
  level: z.array(z.string()).default([]),
  service: z.string().optional(),
  q: z.string().optional(),
  pattern: z.string().optional(),
  trace: z.string().optional(),
  metric: z.string().optional(),
  status: z.string().optional(),
});

export type SignalsFilters = z.infer<typeof SignalsFiltersSchema>;

/** A partial update of the filters; `undefined` / `[]` clears a key. */
export type SignalsFiltersPatch = Partial<SignalsFilters>;

/** Human labels for the chip row. */
export const SIGNALS_FILTER_LABELS: Record<SignalsFilterKey, string> = {
  system: "System",
  stream: "Stream",
  service: "Service",
  level: "Level",
  q: "Text",
  pattern: "Pattern",
  trace: "Trace",
  metric: "Metric",
  status: "Status",
};

/** The empty filter set. */
export function emptySignalsFilters(): SignalsFilters {
  return { system: [], stream: [], level: [] };
}

function cleanValue(value: string): string | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  return trimmed.slice(0, MAX_FILTER_VALUE_LENGTH);
}

function uniqueValues(values: readonly string[]): string[] {
  const out: string[] = [];
  for (const value of values) {
    const cleaned = cleanValue(value);
    if (cleaned !== undefined && !out.includes(cleaned)) out.push(cleaned);
    if (out.length >= MAX_SIGNALS_FILTER_VALUES) break;
  }
  return out;
}

/**
 * Read the explorer filters from URL search params. Tolerant: blank values are
 * dropped, repeated values de-duplicated, lists capped, unknown params ignored.
 */
export function readSignalsFilters({
  params,
}: {
  params: URLSearchParams;
}): SignalsFilters {
  const filters = emptySignalsFilters();
  for (const key of SIGNALS_FILTER_KEYS) {
    if (MULTI_VALUE_KEYS.has(key)) {
      const values = uniqueValues(params.getAll(key));
      if (key === "system") filters.system = values;
      else if (key === "stream") filters.stream = values;
      else filters.level = values;
      continue;
    }
    const raw = params.get(key);
    const value = raw === null ? undefined : cleanValue(raw);
    if (value !== undefined) {
      filters[key as Exclude<SignalsFilterKey, "system" | "stream" | "level">] =
        value;
    }
  }
  return filters;
}

/** Apply a patch to filters (pure). `undefined` / blank / `[]` clears a key. */
export function applySignalsFiltersPatch({
  filters,
  patch,
}: {
  filters: SignalsFilters;
  patch: SignalsFiltersPatch;
}): SignalsFilters {
  const next: SignalsFilters = {
    ...filters,
    system: [...filters.system],
    stream: [...filters.stream],
    level: [...filters.level],
  };
  for (const key of SIGNALS_FILTER_KEYS) {
    if (!(key in patch)) continue;
    if (key === "system" || key === "stream" || key === "level") {
      next[key] = uniqueValues(patch[key] ?? []);
      continue;
    }
    const value = patch[key];
    const cleaned = value === undefined ? undefined : cleanValue(value);
    if (cleaned === undefined) delete next[key];
    else next[key] = cleaned;
  }
  return next;
}

/**
 * Write filters into a COPY of `params`: every filter key is rewritten, every
 * other param (global scope `env` / `from` / `to` / `refresh`, `kiosk`, ...) is
 * kept as is.
 */
export function writeSignalsFilters({
  params,
  filters,
}: {
  params?: URLSearchParams;
  filters: SignalsFilters;
}): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const key of SIGNALS_FILTER_KEYS) next.delete(key);
  for (const key of SIGNALS_FILTER_KEYS) {
    const value = filters[key];
    if (Array.isArray(value)) {
      for (const item of uniqueValues(value)) next.append(key, item);
    } else if (value !== undefined) {
      const cleaned = cleanValue(value);
      if (cleaned !== undefined) next.set(key, cleaned);
    }
  }
  return next;
}

/**
 * Href of an explorer view: `/signals/<kind>?<filters>`. Use it for every
 * cross-link INTO the explorer (a system page, a trace waterfall's "logs of
 * this trace", a log line's trace id) so links never hand-build the query.
 * `keep` carries other params (e.g. the current global scope) along.
 */
export function buildSignalsHref({
  kind,
  filters,
  keep,
}: {
  kind: string;
  filters?: SignalsFiltersPatch;
  keep?: URLSearchParams;
}): string {
  const parsedKind = SignalKindSchema.parse(kind);
  const merged = applySignalsFiltersPatch({
    filters: emptySignalsFilters(),
    patch: filters ?? {},
  });
  const search = writeSignalsFilters({ params: keep, filters: merged });
  const query = search.toString();
  return `${SIGNALS_EXPLORER_BASE_PATH}/${parsedKind}${query ? `?${query}` : ""}`;
}

/** One choice a tab offers for a filter key (a stream, a system, a service). */
export interface SignalsFilterOption {
  value: string;
  label: string;
}

/** Options per filter key, reported by the active tab. */
export type SignalsFilterOptions = Partial<
  Record<SignalsFilterKey, readonly SignalsFilterOption[]>
>;

/**
 * Stream filter options from the lazily listed streams plus the streams the
 * current reads already covered (authorized, free names). Listed entries win;
 * covered ones fill in, so chips and table cells have names without loading
 * the full stream list.
 */
export function mergeStreamOptions({
  listed,
  covered,
}: {
  listed: ReadonlyArray<{ id: string; name: string }> | undefined;
  covered: ReadonlyArray<{ id: string; name: string }> | undefined;
}): SignalsFilterOption[] {
  const byId = new Map<string, string>();
  for (const stream of covered ?? []) byId.set(stream.id, stream.name);
  for (const stream of listed ?? []) byId.set(stream.id, stream.name);
  return [...byId].map(([value, label]) => ({ value, label }));
}

/** What "Open as query" opens: an ad-hoc dashboard query (built by the tab). */
export interface SignalsOpenAsQuery {
  /** Absolute app href of the ad-hoc query page, seeded with this view. */
  href: string;
}

/**
 * Context every tab filler receives. All values are referentially stable
 * between renders that do not change them (the shell memoizes), so fillers can
 * depend on them in effects without loops.
 */
export interface SignalsExplorerTabContext {
  /** The tab's kind (its own `metadata.kind`). */
  kind: string;
  /** Current filters, read from the URL. */
  filters: SignalsFilters;
  /** Patch the filters (writes the URL; history is replaced, not pushed). */
  setFilters: (patch: SignalsFiltersPatch) => void;
  /** Global scope environment id, when one is selected. */
  environmentId?: string;
  /** Resolved time window (ISO-8601) from the global scope. */
  from: string;
  to: string;
  /** True when the window follows "now" (auto refresh is on). */
  live: boolean;
  /** Auto-refresh interval in seconds (0 = off). */
  refreshSeconds: number;
  /**
   * Report the choices and labels the tab knows for filter keys (stream names,
   * system names, services). The shell uses them as chip labels and as the
   * "Add filter" choices. Pass a stable object (`useMemo`).
   */
  reportFilterOptions: (options: SignalsFilterOptions) => void;
  /** Report the current view as an ad-hoc query, or `undefined` when it has none. */
  setOpenAsQuery: (query: SignalsOpenAsQuery | undefined) => void;
  /**
   * The filter key the user is currently choosing a value for in the "Add
   * filter" popover, or `undefined`. Tabs use it (with
   * {@link needsFilterOptions}) to load the choices lazily.
   */
  pickerKey?: SignalsFilterKey;
  /** Href of another explorer view, keeping the current global scope. */
  buildHref: (args: { kind: string; filters?: SignalsFiltersPatch }) => string;
}

/** Metadata of a tab filler. */
export interface SignalsExplorerTabMetadata extends SlotOrdering {
  /** URL segment of the tab: `/signals/<kind>`. */
  kind: string;
  /** Tab label, e.g. "Logs". */
  label: Text;
  /** Filter keys this tab honors; the chip row offers only these. */
  supportedFilters: readonly SignalsFilterKey[];
  /**
   * Read gate of the tab: `{ procedure }` of the tab's main multi-stream read.
   * The tab shows when the user holds its rule globally OR any team grant on
   * the stream type (the multi-stream reads are `listFilter` scoped, so a
   * team grant on one stream is enough).
   */
  gate: Gate;
  /**
   * Optional hook returning the number shown on the tab: the problems in the
   * selected time range ("54 errors"), or how much there is without any.
   * It must be ONE cheap, set-based read over the covered streams (a plugin's
   * `count*AcrossStreams`). The shell calls it for EVERY readable tab on page
   * load, not only the open one, so each tab shows its number up front: keep
   * it a COUNT, never a row read. Return `undefined` while loading.
   */
  useTabCount?: (args: SignalsTabCountArgs) => SignalsTabCount | undefined;
}

/** What the shell hands a tab's `useTabCount` hook. */
export interface SignalsTabCountArgs {
  /** The stream / system chips and the other URL filters. */
  filters: SignalsFilters;
  /** ISO start of the selected time range. */
  from: string;
  /** ISO end of the selected time range. */
  to: string;
  /** The top-bar environment; streams without an environment always count. */
  environmentId: string | undefined;
}

/**
 * The one number a tab shows after its label. A problem reads "54 errors" in
 * red; without problems the tab shows how much there is, and `label` explains
 * the number to the pointer and to screen readers.
 */
export interface SignalsTabCount {
  count: number;
  /** What the number counts, for this number: "errors", "metrics". */
  label: Text;
  /** The number counts problems. */
  problem?: boolean;
}

/** A word that is counted, with its plural when it is not `singular` + "s". */
export interface SignalsTabNoun {
  singular: string;
  plural?: string;
}

/**
 * The stream scope of a tab's multi-stream reads: explicit streams and the
 * streams linked to systems from the URL chips, narrowed to the selected
 * environment (streams without an environment are always in scope).
 */
export function buildSignalsStreamScope({
  filters,
  environmentId,
}: {
  filters: Pick<SignalsFilters, "system" | "stream">;
  environmentId?: string | undefined;
}): StreamScopeInput {
  const scope: StreamScopeInput = {};
  if (filters.stream.length > 0) scope.streamIds = filters.stream;
  if (filters.system.length > 0) scope.systemIds = filters.system;
  if (environmentId) scope.environmentId = environmentId;
  return scope;
}

/**
 * The number a tab shows for a count read: the problems when there are any,
 * else the total, and `undefined` while the read is loading.
 */
export function toSignalsTabCount({
  result,
  total,
  problems,
}: {
  result: { total: number; problems?: number | undefined } | undefined;
  /** What the total counts ("line"). */
  total: SignalsTabNoun;
  /** What a problem is called ("error"). Leave it out for a kind without problems. */
  problems?: SignalsTabNoun;
}): SignalsTabCount | undefined {
  if (!result) return undefined;
  const word = ({ count, noun }: { count: number; noun: SignalsTabNoun }) =>
    count === 1 ? noun.singular : (noun.plural ?? `${noun.singular}s`);
  if (problems && (result.problems ?? 0) > 0) {
    const count = result.problems ?? 0;
    return { count, label: word({ count, noun: problems }), problem: true };
  }
  return { count: result.total, label: word({ count: result.total, noun: total }) };
}


/**
 * Whether a tab must load the choices / labels for a filter key: only while
 * the user is picking a value for it, or when the URL already holds a value of
 * that key (a chip needs its label). The queryless default view loads none.
 */
export function needsFilterOptions({
  filters,
  pickerKey,
  filterKey,
}: {
  filters: SignalsFilters;
  pickerKey: SignalsFilterKey | undefined;
  filterKey: SignalsFilterKey;
}): boolean {
  if (pickerKey === filterKey) return true;
  const value = filters[filterKey];
  return Array.isArray(value) ? value.length > 0 : value !== undefined;
}

/**
 * One tab of the Signals explorer. Contributed by a stream plugin.
 *
 * @example
 * ext.slot(SignalsExplorerTabSlot, {
 *   id: "signals-tab",
 *   metadata: {
 *     kind: "logs",
 *     label: "Logs",
 *     order: 0,
 *     supportedFilters: ["system", "stream", "level", "q", "pattern", "trace"],
 *     gate: { procedure: LogstreamApi.contract.searchEventsAcrossStreams },
 *   },
 *   reads: [LogstreamApi.contract.searchEventsAcrossStreams],
 *   load: () => import("./components/LogsSignalsTab").then((m) => ({ default: m.LogsSignalsTab })),
 * })
 */
export const SignalsExplorerTabSlot = createSlot<
  SignalsExplorerTabContext,
  SignalsExplorerTabMetadata
>({ plugin: pluginMetadata, id: "signals-explorer.tab" });

/** Pick the tab to show: the requested kind if registered, else the first by order. */
export function resolveSignalsTab<T extends { kind: string; order?: number }>({
  tabs,
  requestedKind,
}: {
  tabs: readonly T[];
  requestedKind: string | undefined;
}): T | undefined {
  const sorted = [...tabs].toSorted((a, b) => (a.order ?? 0) - (b.order ?? 0));
  if (requestedKind) {
    const match = sorted.find((tab) => tab.kind === requestedKind);
    if (match) return match;
  }
  return sorted[0];
}

/**
 * Access resource every stream plugin (logs, metrics, traces) names its rules
 * after: `defineResource(meta, "stream", ...)`, so its read rule is
 * `<pluginId>.stream.read`. The Signals explorer names those rules by id to
 * know, without importing any stream plugin, whether a visitor may read a tab.
 */
export const STREAM_ACCESS_RESOURCE = "stream";

/** The stream plugins the explorer has tabs for, by plugin id (see `SignalsExplorerTabSlot`). */
const STREAM_PLUGIN_IDS = ["logstream", "metricstream", "tracestream"] as const;

/** What each stream plugin's streams are called, in the rule label and description. */
const STREAM_KIND_NAMES = {
  logstream: { label: "Log stream", plural: "Log streams" },
  metricstream: { label: "Metric stream", plural: "Metric streams" },
  tracestream: { label: "Trace stream", plural: "Trace streams" },
} as const satisfies Record<
  (typeof STREAM_PLUGIN_IDS)[number],
  { label: string; plural: string }
>;

const streamReadRules: AccessRule[] = STREAM_PLUGIN_IDS.map((pluginId) =>
  defineAccessRule({
    plugin: { pluginId },
      resource: STREAM_ACCESS_RESOURCE,
      label: STREAM_KIND_NAMES[pluginId].label,
      labelPlural: STREAM_KIND_NAMES[pluginId].plural,
      level: "read",
      description: `Read ${STREAM_KIND_NAMES[pluginId].plural.toLowerCase()}`,
    }),
);

/**
 * Who sees Explore > Signals. Each tab gates itself on its stream type (the
 * global rule OR a team grant), so the page opens, and the entry shows, when
 * the visitor holds a stream plugin's read rule (a manage rule or `*` implies
 * it) or is in a team (whose grants the page resolves per tab). An anonymous
 * visitor whose role holds no stream rule never sees it.
 */
export const SIGNALS_EXPLORER_GATE: Gate = {
  any: [{ anyRule: streamReadRules }, { inAnyTeam: true }],
};
