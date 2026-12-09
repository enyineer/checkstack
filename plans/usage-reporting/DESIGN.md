# Usage reporting: design

Opt-in, anonymous usage data that helps shape Checkstack's roadmap. Ships in
the 1.0 PR (#567). This file is the shared spec for everyone building it.

## Principles (non-negotiable)

- **Opt-in.** Nothing is sent until a platform admin picks a level. Never gate
  any feature on consent.
- **Anonymous.** A random installation id (UUID v4, generated once, never
  derived from hostname, domain, license, user or IP). No user ids, emails,
  names, free text, URLs, query strings, hostnames, IPs, system/check/incident
  names, config values or stack traces. Sizes are BUCKETED, never exact.
- **Never sold or shared.** Stored only in our own Cloudflare account.
- **Visible, not buried.** A required choice on first admin login; status shown
  on the About page and in platform settings.
- **Scale-correct.** Counters live in Postgres (never pod memory); exactly ONE
  report per cluster per day via a scheduled queue job.
- **Name: "usage reporting".** Never "telemetry" (that is the OTel ingest
  feature in `telemetry-*`).

## Levels (cumulative)

| Level | Adds |
|-------|------|
| `off` | nothing is collected or sent |
| `basic` | installation id, Checkstack release version, deployment kind (docker / kubernetes / other), runtime (bun version, os, arch), infrastructure kinds (cache/queue backend ids), first-party plugin ids + count of third-party plugins, size buckets (systems, health checks, users, teams) |
| `usage` | basic + feature counters contributed by plugins (e.g. health checks by strategy id, incidents opened, automation runs, AI tool calls by tool name, dashboards, status pages) + IA counters (page views per IA route id, nav source: sidebar / command palette / breadcrumb / link, legacy-redirect hits, not-found hits) |
| `errors` | usage + error fingerprints: `{ kind: "backend" \| "frontend", errorClass, locationHash, pluginId, count }`. `locationHash` = sha256 of the top in-repo frame `file:function` (no line numbers, no message text) truncated to 16 hex chars |

Size buckets: `0`, `1-10`, `11-50`, `51-200`, `201-1000`, `1001+`.
Only FIRST-PARTY plugin ids (`@checkstack/*` packages shipped in this repo) are
listed; third-party plugins are a count only (their names could identify an org).
Feature counters may only use keys from a closed set (strategy ids, tool names,
route ids) - never user-supplied strings.

## Payload (versioned, zod, in `@checkstack/usage-reporting-common`)

```ts
UsageReport = {
  schemaVersion: 1,
  installationId: string (uuid),
  level: "basic" | "usage" | "errors",
  periodStart: string (ISO), periodEnd: string (ISO),   // the day covered
  basic: { version, deployment, runtime: { bun, os, arch }, infrastructure: Record<string,string>,
           plugins: { firstParty: string[], thirdPartyCount: number },
           sizes: Record<string, Bucket> },
  usage?: { features: Record<string /* "<pluginId>.<counter>" */, number>,
            ia: { routeViews: Record<string /* route id */, number>,
                  navSource: Record<"sidebar"|"commandPalette"|"breadcrumb"|"link"|"other", number>,
                  legacyRedirects: number, notFound: number } },
  errors?: { fingerprints: Array<{ kind, errorClass, locationHash, pluginId, count }> }  // capped at 200
}
```

`USAGE_REPORT_CATEGORIES` lists every category with a one-line human
description; the consent UI renders from it. `SCHEMA_VERSION` bumps when a
category is ADDED; that is what triggers a re-ask.

## Consent state (backend, Postgres)

Single row: `level`, `decidedAt`, `acknowledgedSchemaVersion`,
`declinedAtMajor` (release major at the time of an `off` decision),
`installationId`, `lastReportAt`, `lastReportPayload` (jsonb, for the preview),
`lastReportStatus`.

`needsDecision` (shown to platform admins only) is true when no env override is
set AND one of:
- no decision yet;
- `level != off` and `acknowledgedSchemaVersion < SCHEMA_VERSION` (new category);
- `level == off` and current release major > `declinedAtMajor` (ask once per major).

Env overrides (pre-answer; the admin is never asked, UI shows "set by the
environment" read-only):
- `CHECKSTACK_USAGE_REPORTING=off|basic|usage|errors`
- `DO_NOT_TRACK=1` -> `off`
- `CHECKSTACK_USAGE_REPORTING_ENDPOINT` overrides the ingest URL (tests, staging).
  Default `https://usage.checkstack.dev/v1/report`.

## Sending

Daily scheduled queue job (one per cluster). Builds the report for the previous
day from the Postgres counters, POSTs it (5s timeout, failures logged at debug
and recorded in `lastReportStatus`, never retried more than the queue's normal
retry), stores it as `lastReportPayload`, then deletes the sent counter rows.
Counters older than 7 days are pruned even when off. When `off`, nothing is
collected at all (counter writes are no-ops).

## Ingest (Cloudflare Worker + D1, `usage.checkstack.dev`)

- `POST /v1/report`: validate against the same zod schema (reject unknown
  schemaVersion with 400), never read/store the client IP or headers beyond
  content-type, upsert one row per `(installationId, periodStart)`, reject more
  than ~2 reports per installation per day (429).
- Daily cron: aggregate into `daily_stats` (installs active in last 30 days,
  versions, deployment kinds, levels, feature/route totals) and delete raw
  reports older than 90 days.
- `GET /v1/stats`: public JSON of the aggregates only, cached, with every
  breakdown bucket under 5 installations folded into "other" (k-anonymity).
- `GET /`: a minimal public stats page rendered from `/v1/stats`.
