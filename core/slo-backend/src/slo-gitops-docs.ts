import type { KindDocs } from "@checkstack/gitops-common";

/** Self-documentation of the `SLO` kind (validated against the schema in tests). */
export const sloKindDocs: KindDocs = {
  summary:
    "A service level objective: a reliability target (for example 99.9 percent availability over 30 days) for a system.",
  description: [
    "An **SLO** states how reliable a system has to be. Checkstack derives the achieved availability from the system's health history and tracks the **error budget** (how much downtime the target still allows), burn rate and streaks. An SLO that breaches its budget shows on the system page and can drive notifications and automations.",
    "An SLO targets a system. By default it covers the system's overall availability (all of its health checks together). Set `healthcheckRef` to measure a single health check on that system instead. A system can have several SLOs (for example a 99.9 percent 30-day and a 99.95 percent 90-day one).",
  ].join("\n\n"),
  whenToUse: [
    "Declare an SLO when a system has a reliability promise you want to track and alert on.",
    "Do not declare one just to see uptime: every system already shows its availability. An SLO adds a target, an error budget and burn-rate alerts.",
  ].join("\n\n"),
  examples: [
    {
      title: "Availability SLO with maintenance exclusion and burn-rate thresholds",
      description:
        "A 99.9 percent, 30-day SLO for the payments API that ignores planned maintenance windows and downtime caused by listed upstream systems.",
      yaml: `apiVersion: checkstack.dev/v1
kind: SLO
metadata:
  name: payments-availability
  title: Payments availability
spec:
  systemRef:
    apiVersion: checkstack.dev/v1
    kind: System
    name: payments-api
  target: 99.9
  windowDays: 30
  dependencyExclusion: strict
  excludedDependencyRefs:
    - apiVersion: checkstack.dev/v1
      kind: System
      name: third-party-payments
  excludeMaintenanceWindows: true
  burnRateThresholds:
    warningPercent: 50
    criticalPercent: 80
    fastBurnMultiplier: 5
`,
    },
    {
      title: "SLO for one health check",
      description: "Measures only the HTTP check, not the whole system.",
      yaml: `apiVersion: checkstack.dev/v1
kind: SLO
metadata:
  name: payments-http-availability
spec:
  systemRef:
    apiVersion: checkstack.dev/v1
    kind: System
    name: payments-api
  healthcheckRef:
    apiVersion: checkstack.dev/v1
    kind: Healthcheck
    name: payments-http
  target: 99.5
  windowDays: 7
`,
    },
  ],
  minimalExample: `apiVersion: checkstack.dev/v1
kind: SLO
metadata:
  name: payments-availability
spec:
  systemRef:
    apiVersion: checkstack.dev/v1
    kind: System
    name: payments-api
  target: 99.9
  windowDays: 30
`,
  references: [
    {
      field: "spec.systemRef",
      kind: "System",
      description: "The system the SLO is for, by its metadata.name. Required.",
    },
    {
      field: "spec.healthcheckRef",
      kind: "Healthcheck",
      description:
        "Narrows the SLO to one health check on that system.",
    },
    {
      field: "spec.excludedDependencyRefs[]",
      kind: "System",
      description:
        "Upstream systems whose downtime is not counted against this SLO (see dependencyExclusion).",
    },
  ],
  dependsOn: ["System", "Healthcheck"],
  onApply: {
    create:
      "Creates the objective for the referenced system (and health check) with the target, window and options. Missing options use the defaults shown in the field reference.",
    update:
      "Updates target, window, dependency exclusion, maintenance handling and burn-rate thresholds in place. `systemRef` and `healthcheckRef` are fixed when the SLO is created, as in the API: a sync that changes either fails with an error naming the field and changes nothing. To retarget an SLO, give the manifest a new `metadata.name` (and remove the old one).",
    delete:
      "Deleting the manifest orphans the SLO (or deletes it with deletion policy `auto`). Deleting an SLO is destructive: its tracking stops.",
  },
  notes: [
    "`metadata.name` is only the GitOps identity: an SLO has no display name.",
    "`target` is a percentage between 0 and 100 (99.9 means 99.9 percent). `windowDays` is a whole number of days, at most 3650.",
    "`dependencyExclusion: strict` counts all downtime; `self-only` does not count downtime attributed to upstream dependencies.",
  ],
};
