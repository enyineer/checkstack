---
title: Signals explorer tabs
description: How the Explore > Signals page is built and how a stream plugin contributes a tab through SignalsExplorerTabSlot and the multi-stream reads.
---

The Signals explorer (`/signals/:kind`) is a platform page owned by `@checkstack/telemetry-frontend`. It renders the tab bar, the filter chips, the URL state and the **Open as query** button, and nothing else: every tab is a filler of `SignalsExplorerTabSlot` contributed by a stream plugin. The telemetry platform never imports a stream plugin, so the dependency direction stays from the specific plugin to the general one (see [packages vs plugins](/checkstack/developer-guide/architecture/packages-vs-plugins/)). A new kind of signal is a new filler, not a change to the page.

## Routes

`telemetryRoutes` (in `@checkstack/telemetry-common`) declares two routes mounted at `/signals`:

| Route id | Path | IA placement |
| --- | --- | --- |
| `telemetry.signals` | `/signals` | `Explore > Signals` (listed, order 10) |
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
  label: string;
  order: number;
  supportedFilters: readonly SignalsFilterKey[];
  access: { accessRule: AccessRule; objectType: ResourceType };
  /** One cheap read returning the count shown on the tab. */
  useTabCount?: () => { total: number; problems?: number } | undefined;
}

export const SignalsExplorerTabSlot = createSlot<
  SignalsExplorerTabContext,
  SignalsExplorerTabMetadata
>("plugin.telemetry.signals-explorer.tab");
```

- **`access`** gates the tab with `useCanAccessType`: the global rule OR any team grant on `objectType`. Use your stream type's read rule and resource type; the multi-stream reads are `listKey`-scoped, so a team grant on one stream is enough.
- **`supportedFilters`** limits the chips the page shows and offers for your tab. The keys are `system`, `stream`, `service`, `level`, `q`, `pattern`, `trace`, `metric` and `status`.
- **`reportFilterOptions`** gives the page the choices and labels for your keys (stream names, system names, services). Pass a memoized object; the page uses it for chip labels and the **Add filter** lists.
- **`setOpenAsQuery`** enables **Open as query**. Build the href with `buildExploreQueryHref` from `@checkstack/dashboards-common`, or pass `undefined` when the view cannot be one dashboard query.
- **`buildHref`** links to another explorer view while keeping the current time range and environment.

- **`useTabCount`** is optional. The page mounts it for every readable tab (not only the active one) and shows the result as the tab's count, so it must be ONE cheap read. The stream plugins return the number of readable streams (`total`) and how many of them had errors in the last 24 hours (`problems`, the red "1/4" look), both from the batched `listStreamSummaries`, which the streams list shares through the query cache.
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
});
// Every result carries the scope it covered:
// { streams: { id, name }[], deniedStreamIds: string[], truncated: boolean }
```

- `streamIds` keeps only those streams and `systemIds` only the streams linked to those systems; with both set, a stream must match both. With neither, every stream is a candidate.
- The handler resolves the candidates, then `decideStreamReadScope` keeps only the readable ones (through the `listKey` hook `filterReadableIds`), caps them at `MAX_SCOPED_STREAMS` (20) and reports explicitly requested ids that were denied. A service caller reads every candidate; a caller without the hook gets nothing (fail closed).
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
import { createSlotExtension } from "@checkstack/frontend-api";
import { SignalsExplorerTabSlot } from "@checkstack/telemetry-common";

createSlotExtension(SignalsExplorerTabSlot, {
  id: "myplugin.signals-tab",
  metadata: {
    kind: "profiles",
    label: "Profiles",
    order: 30,
    supportedFilters: ["system", "stream", "service"],
    access: {
      accessRule: myAccess.read,
      objectType: myResourceTypes.stream,
    },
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
  const { data } = client.searchProfilesAcrossStreams.useQuery({
    ...(filters.stream.length > 0 ? { streamIds: filters.stream } : {}),
    ...(filters.system.length > 0 ? { systemIds: filters.system } : {}),
    from: new Date(from),
    to: new Date(to),
  });
  const options = useMemo(
    () => ({ stream: mergeStreamOptions({ listed: undefined, covered: data?.streams }) }),
    [data],
  );
  useEffect(() => reportFilterOptions(options), [options, reportFilterOptions]);
  useEffect(() => setOpenAsQuery(undefined), [setOpenAsQuery]);
  return data ? <SignalsScopeNotice scope={data} /> : null;
}
```

The reference fillers are `LogsSignalsTab`, `MetricsSignalsTab` and `TracesSignalsTab` under each stream plugin's `src/components/signals/`, with their pure input and link builders in `src/lib/signals-tab.logic.ts`.

## Landing counts

The **Signals** card on `/explore` shows one count per stream kind. Each stream plugin contributes an `IaLandingStatSlot` filler with `metadata: { routeIds: ["telemetry.signals"] }` that renders "N log streams" from its own `listStreams`.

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
