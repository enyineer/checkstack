import type { KindDocs, KindExtensionDocs } from "@checkstack/gitops-common";

/**
 * Self-documentation of the `Healthcheck` kind and the `System.healthchecks`
 * extension. Read by the Kind registry, the JSON Schema endpoint and the AI
 * tools; every example is validated against the real schema in tests.
 */

export const healthcheckKindDocs: KindDocs = {
  summary:
    "A health check: a probe (HTTP request, TCP connect, SQL query, script, ...) that runs on a schedule and decides whether something is healthy.",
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
      yaml: `apiVersion: checkstack.io/v1alpha1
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
apiVersion: checkstack.io/v1alpha1
kind: System
metadata:
  name: payments-api
  title: Payments API
spec:
  healthchecks:
    - ref:
        kind: Healthcheck
        name: payments-http
`,
    },
  ],
  minimalExample: `apiVersion: checkstack.io/v1alpha1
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
    "Use `{{ environment.<field> }}` and `{{ system.metadata.<field> }}` templates in templatable fields (such as a collector `url`) so one check covers every environment.",
    "Collectors fail only when the probe itself could not complete (connection refused, timeout). A 404, a non-zero exit code or an empty result is recorded as a metric and graded by `assertions`, so write the expectation as an assertion.",
    "Strategies and collectors are validated strictly when the manifest is validated and when it syncs: a misspelled config field is an error, not ignored.",
  ],
};

export const systemHealthchecksExtensionDocs: KindExtensionDocs = {
  summary: "Assign health checks to the system, with optional thresholds and satellites.",
  description: [
    "Each entry assigns one `Healthcheck` to the system, so the check starts running for it. The list is the desired set: checks that are no longer listed are unassigned. An empty or omitted list leaves the assignments untouched.",
    "`degradedThreshold` and `unhealthyThreshold` set how many consecutive failures turn the system degraded or unhealthy (defaults 2 and 5 when only one is given). `satelliteIds` runs the check from those remote satellites, and `includeLocal` controls whether it also runs from the Checkstack server. `recoverySeconds` is how long the check must stay healthy before its problem closes (60 to 86400 seconds); omit it for Automatic, about two runs between 2 and 30 minutes. `notificationPolicy` tunes notifications for this assignment only.",
  ].join("\n\n"),
  example: `apiVersion: checkstack.io/v1alpha1
kind: System
metadata:
  name: payments-api
spec:
  healthchecks:
    - ref:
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
