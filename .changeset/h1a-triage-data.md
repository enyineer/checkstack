---
"@checkstack/anomaly-common": minor
"@checkstack/anomaly-backend": minor
"@checkstack/anomaly-frontend": patch
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/catalog-backend": minor
"@checkstack/problems-backend": minor
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
---

Home's problem data names things a person can act on.

- Anomalies: an unconfirmed ("suspicious") anomaly is no longer a triage issue; `getIssues` counts the systems that have one as `earlySignals: { systemCount, href }` (a new optional `earlySignals` on `TriageIssueSource`, matching the silent notification policy). A confirmed anomaly is ONE issue per health check and environment, titled from the metric ("Response time above normal", "3 metrics unusual") with the detail "observed 412 ms vs normal 300 ms", and `since` is when it started. Anomaly problem titles and summaries use the same human label (the stored problem key is unchanged).
- `problemHref` on `TriageIssueDraft` / `TriageIssue`: the open problem page of an anomaly or a failing health check, looked up with ONE batched `findActiveMany` per read (new on `ProblemKindHandle`). The link is gated on the problem kind's rule (the anomaly feed rule, the health status rule) instead of `healthcheck.configuration.manage`, so read-only responders get a link.
- `parseFieldPath` moves from `@checkstack/anomaly-frontend` to `@checkstack/anomaly-common`, with new helpers for units, direction and headlines.
- Health-check issues always carry `since` (the failing-streak reader is now required; the open problem's start fills a gap).
- Groups fall back to an editor team when no team owns the system and report `ownerSource: "owner" | "editor" | null`, in one batched read (`auth.getObjectOwners` gains `fallbackToEditors`, and each owner reports its `relation`).
- `getIssues.outsideScope: { down, degraded } | null` counts the readable systems that are Down or Degraded outside the requested scope.
- Severity `info` is "Watch" in every description and doc.
