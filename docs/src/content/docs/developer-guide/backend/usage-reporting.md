---
title: "Usage reporting internals"
description: "Add a usage counter, size metric or category to opt-in usage reporting from a plugin, how error fingerprints are computed, and how the ingest Worker is deployed."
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

// register(env)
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
- The reported key is `<pluginId>.<name>`, with `.<label>` appended for a labelled counter or gauge. It must match `FEATURE_KEY_PATTERN` (`^[a-z0-9-]+\.[a-zA-Z0-9_-]+(\.[a-zA-Z0-9_:.-]+)?$`, at most 160 characters). The plugin id comes from the metadata you pass, so you cannot write into another plugin's namespace.
- A `label` must match `^[a-zA-Z0-9][a-zA-Z0-9_:.-]{0,63}$` and, when the metric declares `labels` (a list or a pattern), also be in it. A label that does not match drops that increment silently, and a gauge label that does not match is skipped. Declare `labels` for any metric whose vocabulary you know, so a bug can never send an arbitrary string.
- The level is part of the contract: a size defaults to `basic`, gauges and counters are `usage` (they describe per-feature behaviour, which the basic level promises never to include).
- A duplicate registration of the same key throws.
- **Never use text a user typed** as a label or as a key. Labels must come from a closed set (strategy ids, tool names, route ids). Do not use entity names, ids of user data, URLs or free text. A report parse drops any key that fails the pattern, but the pattern cannot tell a closed id from a customer name, so this is on you.
- A failing `collect` is logged at debug and skipped; it never spoils the report. Keep it cheap, since it also runs when an administrator previews the report.

### First-party only

Third-party plugins are a count in the report, never a name. `buildUsageReport` therefore keeps a size, counter, gauge or page id only when its leading plugin id belongs to a first-party plugin; everything else is dropped. The set of first-party ids is built from `platformInfo.listLoadedPlugins()` (`firstParty` rows of both the backend and the frontend halves, mapped from `@checkstack/<id>-backend` or `-frontend` to `<id>`; hyphens are ignored when matching, because `status-page-backend` registers the id `statuspage`).

A labelled metric whose labels are plugin-owned ids (a health check strategy id such as `healthcheck-http.http`, an AI tool name such as `catalog_listSystems`) declares `pluginScopedLabels: { foldInto }`. A label whose leading segment is not a first-party plugin is reported as `<metric>.<foldInto>` instead, for example `healthcheck.configurations_by_strategy.other` and `ai.tool_calls.third_party`.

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

## Consent rules

The consent logic is pure and tested in `core/usage-reporting-backend/src/consent.ts`. The effective level is the environment override if one is set, otherwise the stored administrator decision, otherwise `off`. `needsDecision` is reported to platform administrators only, and is true when no override is set and:

- there is no decision yet;
- the level is not `off` and `acknowledgedSchemaVersion < SCHEMA_VERSION`;
- the level is `off` and the current release major is greater than `declinedAtMajor`.

The environment is parsed by `parseUsageReportingEnv`:

```ts
interface UsageReportingEnv {
  /** The level the environment fixes, or undefined when the admin decides. */
  override: UsageReportingLevel | undefined;
  /** Where reports are POSTed. */
  endpoint: string;
  /** A set but unusable env value, for a warning at startup. */
  ignored: string[];
}
```

## Error fingerprints

At the `errors` level a fingerprint is `{ kind, errorClass, locationHash, pluginId, count }`. The error message, the stack and any data are never part of it. Equal fingerprints are merged and counted.

```ts
const ErrorFingerprintSchema = z.object({
  kind: z.enum(["backend", "frontend"]),
  errorClass: z.enum(ERROR_CLASS_ALLOWLIST),
  locationHash: z.string().regex(/^[0-9a-f]{16}$/),
  pluginId: z.string().regex(/^[a-z0-9-]{1,64}$/),
  count: CountSchema,
});
```

**Backend.** `fingerprintError` is fed by `onUnhandledError` from `@checkstack/backend-api`.

- `errorClass` is the constructor name when it is on `ERROR_CLASS_ALLOWLIST` (`Error`, `TypeError`, `RangeError`, `ReferenceError`, `SyntaxError`, `EvalError`, `URIError`, `AggregateError`, `ORPCError`, `ZodError`, `AbortError`, `TimeoutError`, `DOMException`, `NonError`), otherwise `Error`. A plugin-defined class name could identify a third party.
- The location is the first stack frame inside this repository (a path containing `/core/`, `/plugins/` or `/node_modules/@checkstack/`), written as `<repo-relative path>:<function>` with no line or column. The same code therefore hashes the same on every install. With no in-repo frame it is `unknown`.
- `locationHash` is the SHA-256 of that text, as the first 16 hex characters.
- `pluginId` is the owning plugin only if it is first-party, otherwise `unknown`. The recorder enforces this (and the class allowlist) for backend and browser fingerprints alike, and the report builder enforces it again, so a client is never trusted.

**Frontend.** `fingerprintClientError` in `core/usage-reporting-frontend/src/logic/fingerprint.ts` runs in the browser for uncaught errors, unhandled rejections, and errors that React error boundaries contain (reported on the frontend-api caught-errors bus).

- It parses the first stack frame with a script location (V8, Gecko or JavaScriptCore formats) and drops the origin, query string, URL hash, line and column.
- It strips the bundler content hash from the file name (`SystemList-Dk3jf92x.js` becomes `SystemList.js`), so a rebuild of the same code keeps its fingerprint.
- The hashed text is `<path>:<function>` (`<anonymous>` when there is no function name), with SHA-256 truncated to 16 hex characters. With no usable frame it is `<unknown>:<anonymous>`.
- `pluginId` is read from the script path, and only for first-party `@checkstack/<name>-frontend` bundles. A third-party plugin or an unknown bundle is `unknown`, because a third-party name could identify an organization.
- An error whose top frame comes from another origin (a browser extension, an ad script) is skipped. A non-error rejection has class `NonError`.
- Fingerprints are counted in memory and sent about once a minute, at most 50 distinct per batch.

## Deploy the ingest Worker

The Worker lives in `core/usage-ingest` and is deployed by `.github/workflows/deploy-usage-ingest.yml`. It deploys stable releases only: `release.yml` calls it when changesets published a release. A release candidate (`release-candidate.yml`) never deploys it, and neither does a merge without a release. A manual dispatch redeploys the current `main`. In the protected `usage-ingest` environment it runs the package tests, applies D1 migrations with `wrangler d1 migrations apply checkstack-usage --remote`, and runs `wrangler deploy`. Migrations are append-only, like every database in this repository.

```bash
cd core/usage-ingest
bunx wrangler d1 migrations apply checkstack-usage --remote
bunx wrangler deploy
```

The workflow needs two repository secrets and one environment:

| Name | Purpose |
|------|---------|
| `CLOUDFLARE_API_TOKEN` | A token scoped to Account / Workers Scripts / Edit, Account / D1 / Edit, and Zone / Workers Routes / Edit plus Zone / WAF / Edit on the `checkstack.dev` zone. |
| `CLOUDFLARE_ACCOUNT_ID` | The Cloudflare account id. |
| Environment `usage-ingest` | Where the deploy job runs. Add protection rules here to gate production deploys. |

The Worker also serves `GET /v1/metrics`: detailed, unfolded aggregates (no installation ids) as Prometheus text behind a bearer token (`INSIGHTS_TOKEN`, a Worker secret), for the maintainers' private Checkstack instance to scrape. The public page at `/` renders the folded aggregates with inline SVG charts and no scripts.

One-time setup (creating the D1 database, putting its id in `wrangler.toml`, the custom domain and the token) is documented step by step in `core/usage-ingest/README.md`. A daily cron at 06:00 UTC (after instances send at 03:07 UTC; a test pins the order) aggregates the previous day and deletes raw reports older than 90 days. The public stats are cached with the Workers Cache API for an hour, and a Cloudflare rate-limiting rule blocks more than 10 `POST /v1/report` requests in 10 seconds from one IP address, because the per-installation daily limit can be bypassed with random installation ids. The rule is code in `core/usage-ingest/edge/rate-limits.ts`, applied by the deploy workflow; the token also needs Zone / WAF / Edit on the zone for it.

## Testing

- Test a new metric's `collect` and that the key passes `FeatureKeySchema`.
- Contribution rules (levels, label allow-lists, descriptions, removal on uninstall) are pinned by `extension-point.test.ts` in `core/usage-reporting-backend`.
- `buildUsageReport` is pure and always parses its result with `UsageReportSchema`, so a test on the builder proves nothing outside the schema can leave the instance.
- The browser-callable procedures `recordUiEvents` and `recordClientErrors` are capped per day in the store (2000 distinct counter keys, 500 distinct error fingerprints; new keys beyond that are dropped, existing keys keep counting). The Postgres store checks and inserts inside one transaction that holds a per-table, per-day advisory lock (`pg_advisory_xact_lock`), so any number of pods cannot push a day past its cap. `store.it.test.ts` proves it against a real database (`CHECKSTACK_IT=1`).
- Dropped keys are never silent. The store returns how many it refused, the recorder adds its own buffer overflow, and the total is written to the `x:dropped` counter (exempt from the cap) and reported as the optional `usage.dropped` field. The ingest Worker validates with the same schema and older Workers ignore the field.
- The Home page has no plugin route (the app shell renders it), so its page id is the fixed word `home` (`SHELL_ROUTE_IDS` in `report.ts`); every other page id is `<pluginId>.<routeName>` with a first-party plugin id.
- The recorder flushes on shutdown through `env.registerShutdownHook` with a 5 second budget, so a SIGTERM writes the buffered counters without ever blocking the shutdown. See the plugin lifecycle section of the plugins page.
- The browser sends its last batch on `pagehide` and when the tab becomes hidden as a `keepalive` fetch built by oRPC's own `RPCLink` (`logic/keepalive.ts`). A `sendBeacon` cannot be used here because the endpoint needs the JSON content type and the session cookie.
- `setLevel` is excluded from AI tools: consent is a human decision. Agents can read the status and preview the report.
- Run the suites with `bun run test core/usage-reporting-backend`, `bun run test core/usage-reporting-frontend` and `bun run test core/usage-ingest`.
