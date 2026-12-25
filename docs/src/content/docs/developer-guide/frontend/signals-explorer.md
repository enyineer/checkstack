---
title: Logs, metrics and traces tabs
description: How the Explore > Logs, metrics and traces page is built and how a stream plugin contributes a tab through SignalsExplorerTabSlot and the multi-stream reads.
---

The page **Explore > Logs, metrics and traces** (`/signals/:kind`), called the signals explorer in code, is a platform page owned by `@checkstack/telemetry-frontend`. It renders the tab bar, the filter chips, the URL state and the **Open as query** button, and nothing else: every tab is a filler of `SignalsExplorerTabSlot` contributed by a stream plugin. The telemetry platform never imports a stream plugin, so the dependency direction stays from the specific plugin to the general one (see [packages vs plugins](/checkstack/developer-guide/architecture/packages-vs-plugins/)). A new kind of signal is a new filler, not a change to the page.

## Routes

`telemetryRoutes` (in `@checkstack/telemetry-common`) declares two routes mounted at `/signals`:

| Route id | Path | IA placement |
| --- | --- | --- |
| `telemetry.signals` | `/signals` | `Explore > Logs, metrics and traces` (listed, order 10) |
| `telemetry.signalsKind` | `/signals/:kind` | child of `telemetry.signals` |

`/signals` opens the first tab by `order`; an unknown `:kind` falls back the same way (`resolveSignalsTab`). The routes have no route-level access rule. Each tab declares its own read gate and the page hides tabs the caller cannot read; with no readable tab it shows an empty state. The routes declare `scope: { environment: true, time: true }`, so the top bar carries the time range.

The stream plugins' own pages (`/settings/telemetry/log-streams`, ...) stay in **Settings > Organization**; their deeper paths do not collide with `/signals/:kind`.

## The slot contract

```ts
import { createSlot } from "@checkstack/frontend-api";

export interface SignalsExplorerTabContext {
  kind: string;
  filters: SignalsFilters;
  setFilters: (patch: SignalsFiltersPatch) => void;
  environmentId?: string;
  from: string; // ISO, resolved from the global time range
  to: string;
  live: boolean;
  refreshSeconds: number;
  /** The filter key being picked in "Add filter", for lazy option loading. */
  pickerKey?: SignalsFilterKey;
  reportFilterOptions: (options: SignalsFilterOptions) => void;
  setOpenAsQuery: (query: SignalsOpenAsQuery | undefined) => void;
  buildHref: (args: { kind: string; filters?: SignalsFiltersPatch }) => string;
}

export interface SignalsExplorerTabMetadata {
  kind: string; // URL segment, a lower-case slug
  label: Text;
  order?: number;
  supportedFilters: readonly SignalsFilterKey[];
  /** Read gate: `{ procedure }` of the tab's main multi-stream read. */
  gate: Gate;
  /** One set-based read returning the count shown on the tab. */
  useTabCount?: (args: SignalsTabCountArgs) => SignalsTabCount | undefined;
}

export const SignalsExplorerTabSlot = createSlot<
  SignalsExplorerTabContext,
  SignalsExplorerTabMetadata
>({ plugin: pluginMetadata, id: "signals-explorer.tab" });
```

- **`gate`** decides who sees the tab. Name the procedure of your tab's main read over many streams. Declare that procedure `instanceAccess: { by: "listFilter" }`, so a team grant on one stream is enough.
- **`supportedFilters`** limits the chips the page shows and offers for your tab. The keys are `system`, `stream`, `service`, `level`, `q`, `pattern`, `trace`, `metric` and `status`.
- **`reportFilterOptions`** gives the page the choices and labels for your keys (stream names, system names, services). Pass a memoized object; the page uses it for chip labels and the **Add filter** lists.
- **`setOpenAsQuery`** enables **Open as query**. Build the href with `buildExploreQueryHref` from `@checkstack/dashboards-common`, or pass `undefined` when the view cannot be one dashboard query.
- **`buildHref`** links to another explorer view while keeping the current time range and environment.
- **`useTabCount`** is optional. It receives `{ filters, from, to, environmentId }` and returns what the tab found in the selected range: `count`, the `label` that is read out, and `problem: true` when the count is one of problems (the red "54 errors" look). The page calls the hook for every readable tab as soon as it loads, not only for the open tab, so every tab shows its number up front. That is why it must be ONE cheap set-based COUNT, the plugin's `count*AcrossStreams`, never a row read. Build the scope with `buildSignalsStreamScope({ filters, environmentId })` and map the result with `toSignalsTabCount`, which counts the problems when there are any and the total otherwise.
- **`pickerKey`** is the filter key the user is choosing a value for in **Add filter**. Load option lists lazily with `needsFilterOptions({ filters, pickerKey, filterKey })`: it is true only while that key is being picked, or when the URL already holds a value of that key (the chip needs its label). The default view loads neither the stream list nor the catalog system list. Stream names for chips and table cells come free from the `streams` of the reads you already made (`mergeStreamOptions({ listed, covered })`).

Every context value is referentially stable while it does not change, so you can depend on it in effects.

## Filters are URL state

All explorer state is in the query string, next to the global scope parameters (`env`, `from`, `to`, `refresh`). `@checkstack/telemetry-common` exports a pure codec. Use it for every link INTO the explorer instead of building query strings by hand:

```ts
import { buildSignalsHref } from "@checkstack/telemetry-common";

// /signals/traces?from=...&to=...&stream=s1&trace=abc
const href = buildSignalsHref({
  kind: "traces",
  filters: { stream: [streamId], trace: traceId },
  keep: new URLSearchParams({ from: start.toISOString(), to: end.toISOString() }),
});
```

`readSignalsFilters`, `writeSignalsFilters` and `applySignalsFiltersPatch` drop blank values, de-duplicate and cap multi-value keys at 50, and never touch other params. `buildSignalsTraceHref` (`@checkstack/tracestream-common`) and `buildSignalsLogsHref` (logstream frontend) wrap it for the trace and correlated-logs cross-links.

## Multi-stream reads

Tabs read through procedures that take a **stream scope** instead of one stream id. The scope schema and the authorization decision live in `@checkstack/telemetry-common` (`multi-stream.ts`), shared by every stream plugin:

```ts
export const StreamScopeInputSchema = z.object({
  streamIds: z.array(z.string()).max(MAX_SCOPE_IDS).optional(),
  systemIds: z.array(z.string()).max(MAX_SCOPE_IDS).optional(),
  environmentId: z.string().optional(),
});
// Every result carries the scope it covered:
// { streams: { id, name }[], deniedStreamIds: string[], truncated: boolean }
```

- `streamIds` keeps only those streams and `systemIds` only the streams linked to those systems; with both set, a stream must match both. With neither, every stream is a candidate.
- The handler resolves the candidates, then `decideStreamReadScope` keeps only the readable ones (against the caller's `ReadCoverage`, resolved by the `listFilter` mode), caps them at `MAX_SCOPED_STREAMS` (20) and reports explicitly requested ids that were denied. A service caller reads every candidate; a caller whose scope cannot be resolved gets nothing (fail closed).
- This is handler-enforced authorization. It is pinned by behavioral tests (global rule holder, team grant holder, neither, service) in `multi-stream.test.ts` and each plugin's `router.rlac.test.ts`, and documented on each procedure with `accessNote: MULTI_STREAM_ACCESS_NOTE`.

| Plugin | Procedure | AI tool |
| --- | --- | --- |
| logstream | `searchEventsAcrossStreams` | `logstream.searchLogsAcrossStreams` |
| logstream | `getSeverityBucketsAcrossStreams` | `logstream.severityStatsAcrossStreams` |
| logstream | `listPatternsAcrossStreams` | `logstream.listPatternsAcrossStreams` |
| metricstream | `listMetricNamesAcrossStreams` | `metricstream.listMetricNamesAcrossStreams` |
| tracestream | `searchTracesAcrossStreams` | `tracestream.searchTracesAcrossStreams` |
| tracestream | `listServicesAcrossStreams` | `tracestream.listServicesAcrossStreams` |

`getSeverityBucketsAcrossStreams` is grouped, not a fan-out: a minute-grain window is one `stream_id = ANY(...)` query summed per bucket and band (`readSeverityBucketsForStreams`). An hour-grain window splits at each stream's own rollup boundary (it depends on the stream's `minuteRetentionHours`), so the reads are planned by `planSeverityReads`: one hourly and one minute query per DISTINCT retention setting, typically two queries for up to 20 streams, plus one read of the streams' retention config.

Log search is one keyset-paginated SQL query over `(stream_id, ts desc, id desc)` (the existing `log_events_stream_ts_idx`). Show the covered scope above your results with `SignalsScopeNotice` from `@checkstack/telemetry-frontend`.

## Example filler

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { SignalsExplorerTabSlot } from "@checkstack/telemetry-common";

const ext = extensionScope({ plugin: pluginMetadata });

ext.slot(SignalsExplorerTabSlot, {
  id: "signals-tab",
  metadata: {
    kind: "profiles",
    label: "Profiles",
    order: 30,
    supportedFilters: ["system", "stream", "service"],
    // The multi-stream read the tab makes: whoever may call it sees the tab.
    gate: { procedure: MyApi.contract.searchProfilesAcrossStreams },
  },
  load: () =>
    import("./components/ProfilesSignalsTab").then((m) => ({
      default: m.ProfilesSignalsTab,
    })),
});

export function ProfilesSignalsTab({
  filters,
  from,
  to,
  reportFilterOptions,
  setOpenAsQuery,
}: SignalsExplorerTabContext) {
  const client = usePluginClient(MyApi);
  const profiles = client.searchProfilesAcrossStreams.useGatedQuery({
    ...(filters.stream.length > 0 ? { streamIds: filters.stream } : {}),
    ...(filters.system.length > 0 ? { systemIds: filters.system } : {}),
    from: new Date(from),
    to: new Date(to),
  });
  // Filter options have a neutral fallback, so `readyData` is fine here.
  const covered = readyData(profiles)?.streams;
  const options = useMemo(
    () => ({ stream: mergeStreamOptions({ listed: undefined, covered }) }),
    [covered],
  );
  useEffect(() => reportFilterOptions(options), [options, reportFilterOptions]);
  useEffect(() => setOpenAsQuery(undefined), [setOpenAsQuery]);
  // Loading, denied (nothing) and error (with "Try again") are handled by the boundary.
  return (
    <QueryBoundary query={profiles} resource="profiles">
      {(data) => <SignalsScopeNotice scope={data} />}
    </QueryBoundary>
  );
}
```

The reference fillers are `LogsSignalsTab`, `MetricsSignalsTab` and `TracesSignalsTab` under each stream plugin's `src/components/signals/`, with their pure input and link builders in `src/lib/signals-tab.logic.ts`.

### Test the filler

Render your tab with a filter set and check what it asks for:

```tsx
import "@checkstack/test-utils-frontend/setup";
import { expect, it } from "bun:test";
import { mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import {
  emptySignalsFilters,
  type SignalsExplorerTabContext,
} from "@checkstack/telemetry-common";
import { MyApi } from "@acme/my-common";
import plugin from "./index";

const context: SignalsExplorerTabContext = {
  kind: "profiles",
  filters: { ...emptySignalsFilters(), stream: ["s1"] },
  from: "2026-01-01T00:00:00.000Z",
  to: "2026-01-01T01:00:00.000Z",
  live: false,
  refreshSeconds: 0,
  setFilters: () => {},
  reportFilterOptions: () => {},
  setOpenAsQuery: () => {},
  buildHref: ({ kind }) => `/signals/${kind}`,
};

it("asks only for the streams in the filter", async () => {
  const view = await renderPlugin({
    plugin,
    extension: "my.signals-tab",
    extensionProps: { ...context },
    apis: [
      mockApi(MyApi, {
        searchProfilesAcrossStreams: async () => ({
          streams: [{ id: "s1", name: "Payments" }],
          deniedStreamIds: [],
          truncated: false,
        }),
      }),
    ],
  });
  expect(view.calls[0]).toMatchObject({ input: { streamIds: ["s1"] } });
});
```

## Environment scope

`SignalsExplorerTabContext.environmentId` is the top-bar environment. Every multi-stream read takes `environmentId` in its scope (`StreamScopeInputSchema`); the handler keeps the streams of that environment plus the streams with no environment (`streamMatchesEnvironment`, applied inside `resolveStreamScopeCandidates`). The environment is stored on the stream (`environmentId`, nullable) by each stream plugin, set in the stream create and settings forms with a caller-scoped `field.resource` picker of catalog environments (`streamDetailsShape` and `STREAM_ENVIRONMENT_FIELD_UI` from `@checkstack/telemetry-common`). On the client, use `filterStreamsByEnvironment({ streams, environmentId })` to narrow a loaded stream list (the stream picker and the landing counts do).

```ts
import { buildSignalsStreamScope } from "@checkstack/telemetry-common";

const scope = buildSignalsStreamScope({ filters, environmentId });
// { streamIds?, systemIds?, environmentId? }
const events = client.searchEventsAcrossStreams.useGatedQuery({ ...scope, from, to, limit: 100 });
```

## Count reads

Each stream plugin has one count procedure that backs its tab count. Like the other multi-stream reads it declares `{ by: "listFilter" }`, authorizes in the handler with `authorizeStreamScope`, and carries `accessNote: MULTI_STREAM_COUNT_ACCESS_NOTE`. Unlike them it counts up to `MAX_COUNTED_STREAMS` (500) readable streams, because the work is one grouped query, not a row read per stream. Input is the shared scope plus `from` / `to` (`CountAcrossStreamsSchema`); the result carries the covered scope, `total`, optional `problems` and `byStream` (`CountAcrossStreamsResultSchema`).

| Plugin | Procedure | AI tool | `total` | `problems` | Query |
| --- | --- | --- | --- | --- | --- |
| logstream | `countLogsAcrossStreams` | `logstream.countLogsAcrossStreams` | Log lines | Error and fatal lines | Sums `log_severity_buckets` (minute tier, `[from, to)`) and `log_severity_hourly` (from the hour of `from`) grouped by stream; the rollup deletes minute rows it rolls up, so a line is in one tier |
| metricstream | `countMetricsAcrossStreams` | `metricstream.countMetricsAcrossStreams` | Metric names per stream seen in the range | none | One `count(distinct name)` over `metric_series` with `last_seen_at >= from` and `first_seen_at < to`, on `metric_series_stream_last_seen_idx` |
| tracestream | `countTracesAcrossStreams` | `tracestream.countTracesAcrossStreams` | Traces that started in the range | Traces with an error | One grouped count over `trace_summaries`, on `trace_summaries_stream_start_idx` |

The tab counts metric names, because names are what it lists. `countSeriesAcrossStreams` answers the same question for series (one name with one set of labels). Neither counts samples: that would be a `sum(count)` over every series' minute buckets, a far larger scan. A series counts as seen when its first-seen time is before `to` and its last-seen time is at or after `from`; a series with a gap inside the range still counts.

## Create a stream from another page

A page that needs a stream but does not own one, such as the source editor, opens the owning plugin's dialog through `CreateStreamSlot` (`@checkstack/telemetry-common`). Each stream plugin contributes one filler, named by the kind of data it stores and gated by its own create procedure:

```ts
ext.slot(CreateStreamSlot, {
  id: "create-stream",
  metadata: { signal: "logs", gate: { procedure: logstreamContract.createStream } },
  load: () =>
    import("./components/CreateStreamDialog").then((m) => ({ default: m.CreateStreamDialog })),
});
```

The context is `{ open, onOpenChange, onCreated }`. The dialog calls `onCreated({ id, name })`, closes, and stays on the page.

## One page frame for every kind of stream

`@checkstack/telemetry-frontend` owns what the three kinds of stream share, so they look and work the same:

- `StreamListPage` is the list under **Settings > Organization > Telemetry**: search, filters, status, columns and row actions. A plugin passes its rows and its own facts.
- `CreateStreamDialog` holds the name, environment and team fields and leaves nothing behind when it is closed.
- `StreamSettingsPage` puts one save bar under all sections of the Settings tab. A section reports its changes with `useStreamSettingsPart({ id, dirty, canSave, save, reset })`.

## Landing counts

The **Logs, metrics and traces** card on `/explore` shows one count per stream kind. Each stream plugin contributes an `IaLandingStatSlot` filler with `metadata: { routeIds: ["telemetry.signals"] }` that renders "N log streams" from its own `listStreams`, narrowed to the global environment with `filterStreamsByEnvironment`.

## Linked to the selected pattern

When the Logs tab has a `pattern` filter and the pattern is among the loaded top patterns, a right-hand panel (`LinkedToPatternPanel`) shows what the pattern connects to. Every read is ONE call for the single selected pattern, never per row:

| Section | Read |
| --- | --- |
| Trace | `tracestream.findTraceById` on a traced line of the pattern the tab already loaded (`pickSampleTraceLine`), plus `logstream.findEventsByTraceId` for the other lines of that trace |
| Systems | `logstream.listSystemLinks` for the pattern's stream, named from the catalog system list |
| Metrics | a link to the Metrics tab filtered to those systems |
| Alerts | `healthcheck.getConfigurations`, filtered client-side to the checks that watch this pattern (`findPatternAlerts`) |

The panel does not show incidents (a log plugin does not depend on the incident plugin) and carries the **Alert when this pattern appears** action.

### Alert when this pattern appears

The action opens `CreatePatternAlertDialog`, shared by the panel, the Top patterns table and the stream's Patterns tab. It does not invent an alerting system: an alert is a health check (`logstream.logstream` strategy with a `logstream.pattern-occurrence` collector), exactly what the `logstream.log-pattern-alerts` AI guidance tells an agent to propose. `buildPatternAlertDraft` builds the draft, the dialog validates it with `healthcheck.validateConfiguration` (the same deep validation `healthcheck.propose` runs, nothing is persisted), shows a summary, and only on confirmation calls `healthcheck.createAndAssign`. Defaults come from `suggestAlertDefaults` (severity band to threshold and window).

```ts
const draft = buildPatternAlertDraft({
  pattern, streamName, threshold: 1, windowMinutes: 5, collectorEntryId: crypto.randomUUID(),
});
await healthClient.validateConfiguration.mutateAsync(draft);
```

`logstream-frontend` imports only `healthcheck-common` (the client definition), never the health-check frontend. Gating follows RLAC: the entry points use one coarse `useSurfaceAccess(HealthCheckApi.contract.createConfiguration)` per tab (never per row), the system picker uses `useManageableResources` on `catalog.system` manage, and the submit is `createAndAssign.useGatedMutation({ gateInput: { systemId } })`.
