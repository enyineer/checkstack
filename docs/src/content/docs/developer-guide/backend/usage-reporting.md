---
title: "Usage reporting internals"
description: Add a usage counter, size metric or category to opt-in usage reporting, and what may never be part of a report.
---

Usage reporting sends an anonymous report once a day for instances that opted in. This page is for plugin authors who want their feature to appear in it, and for maintainers who deploy the receiving Worker. For what users see and what is sent, read [Usage reporting](/checkstack/user-guide/reference/usage-reporting/).

The pieces are:

- `@checkstack/usage-reporting-common`: the report schema, levels and contract. It depends on `zod` only, so the Worker imports the same schema.
- `@checkstack/usage-reporting-backend-api`: the extension point plugins contribute to and its definition types (`SizeMetricDefinition`, `FeatureGaugeDefinition`, `FeatureCounterDefinition`, `UsageCounter`). Depend on this, never on the plugin.
- `@checkstack/usage-reporting-backend`: counters in Postgres, the consent state and the daily job.
- `@checkstack/usage-reporting-frontend`: the consent dialog, settings page and the page-view and client-error recorders.
- `core/usage-ingest`: the Cloudflare Worker and D1 database behind `usage.checkstack.dev`.

## Contribute a metric from a plugin

A domain plugin imports the extension point from `@checkstack/usage-reporting-backend-api` and registers metrics in `init`. The usage reporting plugin imports no domain plugin, and registration is buffered, so load order does not matter.

```ts
interface UsageMetricsExtensionPoint {
  register(definition: { kind: "size" } & SizeMetricDefinition): void;
  register(definition: { kind: "gauge" } & FeatureGaugeDefinition): void;
  /** Returns the handle to call `increment` on at runtime. */
  register(definition: { kind: "counter" } & FeatureCounterDefinition): UsageCounter;
}

/** What every metric declares so the consent preview can describe it. */
interface MetricDescription {
  /** The local name; reported as `<pluginId>.<name>`. */
  name: string;
  label: Text;
  /** What is counted and why it is not personal data. */
  description: Text;
  unit?: Text;
}

interface SizeMetricDefinition extends MetricDescription {
  /** `basic` (default) or `usage`. */
  level?: "basic" | "usage";
  /** The exact current count; the platform buckets it. */
  collect(args: { signal: AbortSignal }): Promise<number>;
}

interface FeatureGaugeDefinition extends MetricDescription {
  level?: "usage";
  /** Allowed label keys (a list or a pattern); others are skipped. */
  labels?: readonly string[] | RegExp;
  /** Current counts by id label, read when a report is built. */
  collect(args: { signal: AbortSignal }): Promise<Record<string, number>>;
  /** Set when the labels are ids owned by a plugin (see "First-party only"). */
  pluginScopedLabels?: { foldInto: string };
}

interface FeatureCounterDefinition extends MetricDescription {
  level?: "usage";
  /** Allowed `increment` labels (a list or a pattern); others are dropped. */
  labels?: readonly string[] | RegExp;
  pluginScopedLabels?: { foldInto: string };
}

interface UsageCounter {
  increment(props?: { label?: string; by?: number }): void;
}
```

Every metric declares a `label` and `description` (`Text`). They are served as `contributedMetrics` by `usageReporting.getStatus` and listed under the report preview, so an administrator sees in words what each plugin metric counts before choosing a level. A report is built with `collect` abandoned after 10 seconds (the `signal` aborts).

The three kinds differ in when they run and at which level they appear:

| Kind | Collected | Level | Use for |
|------|-----------|-------|---------|
| Size metric | When a report is built | `basic` (or `usage`) | A total, such as how many systems exist. Reported as a size range. |
| Feature gauge | When a report is built | `usage` | A current count per id, such as health checks per strategy. |
| Feature counter | At runtime, on each `increment` | `usage` | An event, such as an incident opened. |

```ts
import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend-api";

// In `init`:
const usageMetrics = env.getExtensionPoint(usageMetricsExtensionPoint);
const incidentsOpened = usageMetrics.register({
  kind: "counter",
  name: "incidents_opened",
  label: "Incidents opened",
  description: "How many incidents were opened (a count, no content).",
  unit: "incidents",
});

// Where the event happens:
incidentsOpened.increment();
// With a label from a closed vocabulary (a strategy id, a tool name):
toolCalls.increment({ label: tool.name });
```

`increment` is synchronous, cheap and never throws. Increments are buffered in memory for about 10 seconds and then upserted into shared Postgres rows, so every pod writes the same counters. An increment while the level is below `usage` is a no-op, so you never need to check consent yourself.

### Naming rules

- `name` must match `^[a-zA-Z0-9_-]{1,60}$`. A violation throws at registration.
- The reported key is `<pluginId>.<name>`, with `.<label>` appended for a labeled counter or gauge. It must match `FEATURE_KEY_PATTERN` (`^[a-z0-9-]+\.[a-zA-Z0-9_-]+(\.[a-zA-Z0-9_:.-]+)?$`, at most 160 characters). The plugin id is that of the calling plugin, so you cannot write into another plugin's namespace.
- A `label` must match `^[a-zA-Z0-9][a-zA-Z0-9_:.-]{0,63}$` and, when the metric declares `labels` (a list or a pattern), also be in it. A label that does not match drops that increment silently, and a gauge label that does not match is skipped. Declare `labels` for any metric whose vocabulary you know, so a bug can never send an arbitrary string.
- The level is part of the contract: a size defaults to `basic`, gauges and counters are `usage` (they describe per-feature behavior, which the basic level promises never to include).
- A duplicate registration of the same key throws.
- **Never use text a user typed** as a label or as a key. Labels must come from a closed set (strategy ids, tool names, route ids). Do not use entity names, ids of user data, URLs or free text. A report parse drops any key that fails the pattern, but the pattern cannot tell a closed id from a customer name, so this is on you.
- A failing `collect` is logged at debug and skipped; it never spoils the report. Keep it cheap, since it also runs when an administrator previews the report.

### First-party only

Third-party plugins are a count in the report, never a name. `buildUsageReport` therefore keeps a size, counter, gauge or page id only when its leading plugin id belongs to a first-party plugin; everything else is dropped. The set of first-party ids is built from `platformInfo.listLoadedPlugins()` (`firstParty` rows of both the backend and the frontend halves, mapped from `@checkstack/<id>-backend` or `-frontend` to `<id>`; hyphens are ignored when matching, because `status-page-backend` registers the id `statuspage`).

A labeled metric whose labels are plugin-owned ids (a health check strategy id such as `healthcheck-http.http`, an AI tool name such as `catalog_listSystems`) declares `pluginScopedLabels: { foldInto }`. A label whose leading segment is not a first-party plugin is reported as `<metric>.<foldInto>` instead, for example `healthcheck.configurations_by_strategy.other` and `ai.tool_calls.third_party`.

```ts
usageMetrics.register({
  kind: "counter",
  name: "tool_calls",
  label: "AI tool calls",
  description: "How often each AI tool is called, by tool name.",
  pluginScopedLabels: { foldInto: "third_party" },
});
```

### Add a new category

A category is a whole new kind of data in the report, not another counter. Adding a counter, size or gauge to an existing level needs no schema change. A new category does:

1. Add a NEW schema next to the old one in `core/usage-reporting-common/src/report.ts`: `UsageReportSchemaV2` (never edit a released version), point `UsageReportSchema` at it, and add the section to `USAGE_REPORT_CATEGORIES`, which the consent dialog and settings page render from.
2. Bump `SCHEMA_VERSION` and register the new schema in `usageReportSchemas` and in `AnyUsageReportSchema`. Instances that opted in at an earlier schema version have `acknowledgedSchemaVersion < SCHEMA_VERSION`, so their administrator is asked again. Reports keep following the earlier choice until they answer.
3. The Worker (`core/usage-ingest`) validates each report with the schema of the `schemaVersion` it declares and keeps accepting every registered older version, because instances that have not upgraded keep sending them; stored reports of any version are aggregated. It rejects only unknown or future versions with 400. The release that adds the version also deploys the Worker that accepts it, next to the image build, so it is live before instances upgrade.
4. Update the user page and the field table in [Usage reporting](/checkstack/user-guide/reference/usage-reporting/).

## Inside the platform

To change the platform itself, read [Usage reporting internals](/checkstack/developer-guide/internals/usage-reporting/).
