import type { KindExtensionDocs } from "@checkstack/gitops-common";

/** Self-documentation of the anomaly extensions (validated in tests). */

export const healthcheckAnomalyExtensionDocs: KindExtensionDocs = {
  summary: "Tune anomaly detection for this health check, for every system that uses it.",
  description: [
    "The anomaly engine learns what is normal for each numeric or boolean result of a check (latency, status) and flags deviations before an assertion fails. This namespace sets the **defaults of the check** for all systems that use it.",
    "The whole record is replaced on every sync (GitOps is the source of truth), so write every setting you care about. `fieldOverrides` is keyed by the collector's result field name (for example `responseTimeMs`); the fields a collector offers are listed in the variants of `anomaly.fieldOverrides` on the Healthcheck kind.",
    "Per-system exceptions go on the system, in the `anomaly` namespace of the `System` kind.",
  ].join("\n\n"),
  example: `apiVersion: checkstack.dev/v1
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
  anomaly:
    enabled: true
    baselineWindow: 7d
    notify: true
    fieldOverrides:
      responseTimeMs:
        sensitivity: low
        confirmationWindow: 3
        direction: lower-is-better
        minAbsoluteDelta: 50
`,
  notes: [
    "Defaults when omitted: `enabled: true`, `baselineWindow: 7d`, `notify: true`.",
    "`direction` is one of `higher-is-better`, `lower-is-better`, `deviation`, `dominance`.",
    "`sensitivity` is one of `very-high`, `high`, `normal`, `reduced`, `low`, `very-low`, `minimal` (most to fewest alerts). A number (the band multiplier older YAML used, for example `2`) is still accepted and read as the nearest level.",
  ],
};

export const systemAnomalyExtensionDocs: KindExtensionDocs = {
  summary: "Override anomaly detection for one health check on this system.",
  description: [
    "Each entry is an **exception**: it overrides the check's anomaly settings only for this system's assignment of the referenced health check. Only the fields you list are overridden; everything else follows the check's own anomaly settings.",
    "The list is the desired set: the exceptions of a check that is no longer listed are removed, and an empty list (`anomaly: []`) removes them all. Leaving `anomaly` out keeps them as they are.",
    "Use it for a system that is noisier or stricter than the rest, for example to silence notifications for a batch job while keeping the check for everyone else.",
  ].join("\n\n"),
  example: `apiVersion: checkstack.dev/v1
kind: System
metadata:
  name: payments-api
spec:
  anomaly:
    - healthcheckRef:
        apiVersion: checkstack.dev/v1
        kind: Healthcheck
        name: payments-http
      notify: false
      fieldOverrides:
        responseTimeMs:
          sensitivity: minimal
`,
  references: [
    {
      field: "spec.anomaly[].healthcheckRef",
      kind: "Healthcheck",
      description:
        "The health check this exception applies to, by its metadata.name. It must be synced before (or in the same sync as) the system.",
    },
  ],
};
