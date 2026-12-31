import type { KindDocs, KindExtensionDocs } from "@checkstack/gitops-common";

/**
 * Self-documentation of the `Healthcheck` kind and the `System.healthchecks`
 * extension. Read by the Kind registry, the JSON Schema endpoint and the AI
 * tools; every example is validated against the real schema in tests.
 */

export const healthcheckKindDocs: KindDocs = {
  summary:
    "A health check: a probe (HTTP request, TCP connect, SQL query, script, ...) that runs on a schedule and decides whether something is up.",
  description: [
    "A **Healthcheck** is a reusable check definition: a *strategy* (how to reach the target, for example `healthcheck-http.http`), a run interval, and optional *collectors* that extend the strategy with concrete probes and *assertions* that grade their results.",
    "A health check does nothing on its own. It starts running once a system uses it: list it in the `healthchecks` namespace of a `System` manifest. One check can serve many systems, and it runs once per environment of each system.",
    "Strategies and collectors are plugins, so the set available on this instance, and the config each one accepts, is listed in the *Variants* of the `config` and `collectors[].config` fields. Always use the **fully qualified id** (`<plugin>.<id>`, for example `healthcheck-http.request`), never the short id.",
  ].join("\n\n"),
  whenToUse: [
    "Declare a Healthcheck for every probe you want to run: an endpoint, a port, a database query, a certificate, a script.",
    "Start with the HTTP strategy for anything reachable over HTTP(S): it covers status codes, latency and response content without code to maintain. Use a script check only when no built-in strategy fits.",
  ].join("\n\n"),
  examples: [
    {
      title: "HTTP check with assertions, assigned to a system",
      description:
        "An authenticated HTTP probe that asserts on status code and latency. The system document at the bottom assigns it, so the check actually runs. The bearer token is a secret reference.",
      yaml: `apiVersion: checkstack.dev/v1
kind: Healthcheck
metadata:
  name: payments-http
  title: Payments API HTTP check
  description: Probes the public health endpoint of the payments API.
spec:
  strategy: healthcheck-http.http
  intervalSeconds: 60
  config:
    timeout: 10000
    authType: token
    authToken: \${{ secrets.PAYMENTS_API_TOKEN }}
    allowedHosts: ["*.example.com"]
  collectors:
    - collectorId: healthcheck-http.request
      config:
        url: "{{ environment.baseUrl }}/healthz"
        method: GET
      assertions:
        - field: statusCode
          operator: equals
          value: 200
        - field: responseTimeMs
          operator: lessThan
          value: 1000
---
apiVersion: checkstack.dev/v1
kind: System
metadata:
  name: payments-api
  title: Payments API
spec:
  healthchecks:
    - ref:
        apiVersion: checkstack.dev/v1
        kind: Healthcheck
        name: payments-http
`,
    },
    {
      title: "Check-level defaults with a per-system override",
      description:
        "`assignmentDefaults` sets the thresholds, recovery time, locations and retention every system that lists the check uses. `payments-api` follows all of them; `payments-admin` overrides only the thresholds and follows the rest.",
      yaml: `apiVersion: checkstack.dev/v1
kind: Healthcheck
metadata:
  name: payments-http
spec:
  strategy: healthcheck-http.http
  intervalSeconds: 60
  config: {}
  collectors:
    - collectorId: healthcheck-http.request
      config:
        url: "{{ environment.baseUrl }}/healthz"
  assignmentDefaults:
    stateThresholds:
      mode: consecutive
      degraded:
        minFailureCount: 3
      unhealthy:
        minFailureCount: 6
    recoverySeconds: 300
    includeLocal: true
    satelliteIds:
      - 3f0c6c8e-2d4b-4f7a-9a51-0c1d2e3f4a5b
    retentionConfig:
      rawRetentionDays: 14
      hourlyRetentionDays: 60
      dailyRetentionDays: 730
---
apiVersion: checkstack.dev/v1
kind: System
metadata:
  name: payments-api
spec:
  healthchecks:
    - ref:
        apiVersion: checkstack.dev/v1
        kind: Healthcheck
        name: payments-http
---
apiVersion: checkstack.dev/v1
kind: System
metadata:
  name: payments-admin
spec:
  healthchecks:
    - ref:
        apiVersion: checkstack.dev/v1
        kind: Healthcheck
        name: payments-http
      degradedThreshold: 1
      unhealthyThreshold: 2
`,
    },
  ],
  minimalExample: `apiVersion: checkstack.dev/v1
kind: Healthcheck
metadata:
  name: payments-http
spec:
  strategy: healthcheck-http.http
  intervalSeconds: 60
  config: {}
  collectors:
    - collectorId: healthcheck-http.request
      config:
        url: https://payments.example.com/healthz
`,
  dependsOn: [],
  secrets: [
    "Credentials belong in fields the strategy or collector marks as secret (shown with a lock in the field reference), written as `${{ secrets.NAME }}` where `NAME` is a secret on Settings > Secrets. Such a field is stored as the reference and resolved only at run time.",
    "A secret template in an ordinary field (a header value, a URL) is **not** resolved: it stays literal text and the sync records a warning on the object. Use the strategy's own auth fields (for the HTTP strategy: `authType` with `authToken`, or `authUsername` with `authPassword`).",
  ].join("\n\n"),
  onApply: {
    create:
      "Creates the check with the strategy config and collectors after validating them strictly against the strategy's and collectors' schemas. An unknown strategy or collector, or a config field the schema does not know, fails the document with the list of what is available.",
    update:
      "Replaces the whole definition (declarative: a secret field you omit is removed, never restored from the stored value). Only a real change is written to the check's change log. The status of every system that uses the check is recomputed.",
    delete:
      "Deleting the manifest orphans the check (or deletes it with deletion policy `auto`). Deleting a check removes it from every system it was assigned to and stops its runs.",
  },
  notes: [
    "A check that no `System` lists under `spec.healthchecks` is stored but never runs.",
    "`assignmentDefaults` holds the per-system settings (thresholds, recovery time, locations, environments, notification policy, retention) every assigned system uses unless its `System` entry sets its own. Changing a default updates every system that follows it; a system that overrides a setting keeps its own value.",
    "Use `{{ environment.<field> }}` and `{{ system.metadata.<field> }}` templates in templatable fields (such as a collector `url`) so one check covers every environment.",
    "A check that has credentials AND such a template in its host needs `allowedHosts` in its strategy `config` (for example `[\"*.example.com\"]`): the only hosts it may connect to. A stored check whose settings stay unchanged keeps syncing without it.",
    "Collectors fail only when the probe itself could not complete (connection refused, timeout). A 404, a non-zero exit code or an empty result is recorded as a metric and graded by `assertions`, so write the expectation as an assertion.",
    "Strategies and collectors are validated strictly when the manifest is validated and when it syncs: a misspelled config field is an error, not ignored.",
  ],
};

export const systemHealthchecksExtensionDocs: KindExtensionDocs = {
  summary: "Assign health checks to the system, with optional thresholds and satellites.",
  description: [
    "Each entry assigns one `Healthcheck` to the system, so the check starts running for it. The list is the desired set: checks that are no longer listed are unassigned. An empty list (`healthchecks: []`) unassigns every check; leaving `healthchecks` out keeps the assignments as they are.",
    "`degradedThreshold` and `unhealthyThreshold` set how many consecutive failures turn the system degraded or down (defaults 2 and 5 when only one is given). `satelliteIds` runs the check from those remote satellites, and `includeLocal` controls whether it also runs from the Checkstack server. `recoverySeconds` is how long the check must keep passing before its problem closes (60 to 86400 seconds, or null for Automatic, about two runs between 2 and 30 minutes). `notificationPolicy` tunes notifications for this assignment only.",
    "Every setting an entry omits follows the check's `assignmentDefaults` (the platform default when the check sets none), and keeps following it when the defaults change. A setting the entry names is an override for this system only. Environments always follow the defaults (the entry has no environment field); retention set on the system page is kept across syncs.",
  ].join("\n\n"),
  example: `apiVersion: checkstack.dev/v1
kind: System
metadata:
  name: payments-api
spec:
  healthchecks:
    - ref:
        apiVersion: checkstack.dev/v1
        kind: Healthcheck
        name: payments-http
      degradedThreshold: 2
      unhealthyThreshold: 5
      recoverySeconds: 600
      includeLocal: true
      notificationPolicy:
        suppressDeEscalations: true
`,
  references: [
    {
      field: "spec.healthchecks[].ref",
      kind: "Healthcheck",
      description:
        "The check to assign, by its metadata.name. It must be synced before (or in the same sync as) the system.",
    },
  ],
  notes: [
    "The namespace is `healthchecks` (plural).",
    "`satelliteIds` are satellite ids (not names); find them on the Satellites page.",
  ],
};
