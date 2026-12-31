---
title: "Usage reporting internals"
description: "The consent rules, error fingerprints and the ingest Worker behind usage reporting."
---

This page is for people who change usage reporting. To add a metric from a plugin, read [Usage reporting](/checkstack/developer-guide/backend/usage-reporting/).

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

One-time setup (creating the D1 database, putting its id in `wrangler.toml`, the custom domain and the token) is documented step by step in `core/usage-ingest/README.md`. A daily cron at 06:00 UTC (after instances send at 03:07 UTC; a test pins the order) aggregates the previous day and deletes raw reports older than 90 days; either step runs even when the other one fails. The aggregation reads the reports in pages, so its memory does not grow with the stored data. The public stats are cached with the Workers Cache API for an hour, and a Cloudflare rate-limiting rule blocks more than 10 `POST /v1/report` requests in 10 seconds from one IP address, because the per-installation daily limit can be bypassed with random installation ids. For the same reason the Worker accepts at most 1000 new installations per UTC day. The rule is code in `core/usage-ingest/edge/rate-limits.ts`, applied by the deploy workflow; the token also needs Zone / WAF / Edit on the zone for it.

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
