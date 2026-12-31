---
title: "GitOps kind reference"
description: "Reference for every entity kind and extension Checkstack ships out of the box, including YAML schemas for System, Healthcheck, SLO, Satellite, and more."
---

> [!TIP]
> The live reference is the **GitOps file reference** in **Settings > Personal > Developer tools**. It lists the kinds installed on your instance with every field, a complete example, and a **Validate YAML** panel that checks your files with the rules of a real sync. This page is a static summary of the built-in kinds.

This page is the operator reference for the entity kinds Checkstack ships out of the box. Each kind has its own YAML schema and is registered by a built-in plugin. For the plugin-author side - registering your own kinds or extending an existing one - see [GitOps entity kinds](/checkstack/developer-guide/backend/gitops/entity-kinds/).

## Descriptor envelope

All YAML descriptors follow the Kubernetes-inspired envelope format:

```yaml
apiVersion: checkstack.dev/v1          # Required. Namespace and version.
kind: System                           # Required. The entity kind name.
metadata:                              # Required. Common fields.
  name: my-system                      # Required. URL-safe identifier (lowercase, hyphens).
  title: My System                     # Optional. Human-readable display name.
  description: A brief description     # Optional.
  labels:                              # Optional. Key-value pairs for filtering.
    team: platform
  tags:                                # Optional. String tags.
    - production
spec:                                  # Required. The fields of the kind.
  fields:                              # `fields` is one of the System kind.
    tier: "1"
```

## Omitting a field clears it

GitOps is declarative. On every sync the manifest is the whole truth, so removing an optional field from it clears the stored value instead of keeping the last one. This applies to `metadata.description` and `spec.fields` of `System` and `Environment`, to a health check's `collectors` and `assignmentDefaults`, to an Automation's description and group, and to every secret field of a health check. The one exception is an extension namespace under `spec` (for example `groups`, `environments` or `dependencies`): leaving the whole namespace out means "this manifest does not manage it" and leaves the current state alone, while writing it as an empty list (`groups: []`) means "none" and removes everything.

## References to other files

Use Kubernetes-style structured references to create dependencies between entities:

```yaml
spec:
  healthchecks:
    - ref:
        apiVersion: checkstack.dev/v1
        kind: Healthcheck        # The kind of the referenced entity
        name: payment-db-check   # The metadata.name of the referenced entity
```

The reconciler builds a dependency graph from these refs and reconciles entities in topological order. Every reference names the `apiVersion` of its target; the older form without it is [deprecated](/checkstack/user-guide/concepts/gitops/#deprecated-spelling). A reference must use the kind its field expects (`systemRef` takes `kind: System`); any other kind fails validation.

An unchanged file is applied again when an object it references was deleted and created again. An SLO on that health check then measures the new one and keeps its history. Files that reference each other in a circle are not applied; everything else is.

Each object belongs to one GitOps provider. A document whose namespace, kind and name another provider already manages fails with a conflict error and changes nothing.

## Secret references

Use `${{ secrets.NAME }}` template syntax for sensitive values that should be resolved from the GitOps secret store. Secrets are only resolved in fields the registering plugin marks as secret in its config schema, so secrets never leak through display fields like `metadata.title`.

```yaml partial
spec:
  config:
    password: "${{ secrets.my-database-password }}"
    connectionString: "postgres://user:${{ secrets.DB_PASS }}@host/db"
```

When a secret is replaced, all entities referencing it are automatically flagged for re-reconciliation on the next sync cycle.

## Built-in kinds

### `kind: System` (catalog)

Top-level system, the unit of organization in Checkstack. Optional `spec.fields` holds free-form custom fields (arbitrary key/value pairs) that surface in health-check config templating as `{{ system.metadata.<key> }}`.

```yaml
apiVersion: checkstack.dev/v1
kind: System
metadata:
  name: payment-api
  title: Payment API
spec:
  fields:
    baseUrl: https://payments.example.com
    tier: "1"
```

On reconcile the system is upserted by provenance entity ID, so renames preserve identity. `spec.fields` replaces the system's custom-field set on every reconcile. Omit `spec.fields` to clear all custom fields, and omit `metadata.description` to clear the description: a sync is declarative, so the manifest is the whole truth and an absent optional field never leaves the previous value in place. Use environment `spec.fields` for values that differ per deployment stage and system `spec.fields` for values intrinsic to the system itself.

### `kind: Healthcheck` (healthcheck)

A scheduled health check bound to a strategy and config.

```yaml
apiVersion: checkstack.dev/v1
kind: Healthcheck
metadata:
  name: payment-db-check
spec:
  strategy: healthcheck-http.http   # fully qualified: <plugin>.<strategy>
  intervalSeconds: 60
  config:
    authType: token
    authToken: "${{ secrets.payments-api-token }}"
  collectors:
    - collectorId: healthcheck-http.request   # fully qualified: <plugin>.<collector>
      config:
        url: "https://payments.example.com/healthz"
      assertions:
        - field: statusCode
          operator: equals
          value: 200
```

A check only runs once a system lists it under `spec.healthchecks` (see `System.healthchecks`). The strategy and every collector config are validated strictly: an unknown field or a wrong id fails the document.

A check may list the same collector more than once. Each entry gets its own stable id (`<collectorId>` for the first of a type, then `<collectorId>#2`, `#3`, ...), so each keeps its own secrets across syncs.

### `kind: SLO` (slo)

Reliability targets bound to a system, optionally narrowed to a single healthcheck. The objective UUID is the entity ID in provenance, so renames preserve identity.

```yaml
apiVersion: checkstack.dev/v1
kind: SLO
metadata:
  name: payments-availability
spec:
  systemRef: { apiVersion: checkstack.dev/v1, kind: System, name: payments-api }
  healthcheckRef: { apiVersion: checkstack.dev/v1, kind: Healthcheck, name: payments-http } # optional
  target: 99.9
  windowDays: 30
  dependencyExclusion: strict # or "self-only"
  excludedDependencyRefs: # optional
    - { apiVersion: checkstack.dev/v1, kind: System, name: third-party-payments }
  burnRateThresholds: # optional
    warningPercent: 50
    criticalPercent: 80
    fastBurnMultiplier: 5
```

### `kind: Satellite` (satellite)

Metadata-only declaration of remote execution nodes. The bcrypt token is **never** expressed in YAML - the reconciler discards the random token issued at creation. Operators retrieve a working token with **Replace token** in the satellite's **...** menu in **Settings > Platform > Satellites**. Runtime tags use the envelope's `metadata.labels` (`Record<string, string>`), so there is no duplicate `tags` field on the spec.

```yaml
apiVersion: checkstack.dev/v1
kind: Satellite
metadata:
  name: eu-west-1
  labels:
    tier: prod
    region-group: emea
spec:
  region: eu-west-1
```

The reconciler adopts pre-existing satellites by `metadata.name` on first sync, so manually-created satellites are absorbed safely.

### `kind: Automation` (automation)

Declares an automation - its triggers, conditions, and actions - so the whole workflow lives in Git. The `spec` is the full automation definition (the same shape the visual / YAML editor produces). On reconcile the automation is upserted; reconciled rows are marked GitOps-managed, so the editor shows a lock banner and disables Save / Delete until the change is made in Git.

```yaml
apiVersion: checkstack.dev/v1
kind: Automation
metadata:
  name: jira-on-incident
  title: Open a Jira ticket on incident
  labels:
    group: Incidents # optional: organizes the automations list into sections
    run-as: "<service account id>" # required to run: the application it acts as
spec:
  triggers:
    - event: incident.created
  conditions:
    - "trigger.payload.severity == 'critical'"
  actions:
    - id: file_ticket
      action: integration-jira.create_issue
      config:
        connectionId: "prod-jira"
        projectKey: "OPS"
        summary: "{{ trigger.payload.title }}"
  mode: single
  concurrency_scope: automation
```

The `spec` accepts every automation field: `triggers` (with optional `for:` dwells), structured `conditions`, the full action catalog, `mode`, `concurrency_scope`, `max_runs`, `uses_state`, and `state_window_minutes`. Validation is the same `AutomationDefinitionSchema` the editor uses, so a definition that round-trips in the UI is a valid descriptor. Each action config is also validated against the installed action, and a `metadata.labels.run-as` label must name an existing application, the same checks the API applies; a document that fails them is not applied and the validator reports it.

#### Conditions

`conditions` is an array; every entry must pass (logical AND across the array) before the actions run. Each entry is one of: a template string, an `and` / `or` / `not` combinator, or a structured variant (`numeric_state`, `time`, `state`, `outcome`).

```yaml
conditions:
  # Combinator: and / or / not (recursive, nest any condition)
  - and:
      - "health.system.status == 'unhealthy'"
      - or:
          - "trigger.payload.severity == 'critical'"
          - not: "health.system.in_maintenance"

  # numeric_state: compare a numeric value (literal or scope path) to above / below bounds
  - numeric_state:
      value: "health.system.p95_latency_ms"
      above: 500

  # time: on-call / quiet-hours gating via HH:mm bounds and weekday list
  # after > before = overnight window wrapping midnight
  - time:
      after: "22:00"
      before: "06:00"
      weekday: [1, 2, 3, 4, 5]
      timezone: "Europe/Berlin"

  # state: true when the named system entity has been in status for at least `for`
  - state:
      entity: "payments-api"
      status: unhealthy
      for: { minutes: 30 }
```

> [!NOTE]
> The system referenced by a `state` condition's `entity` (and any system a `numeric_state` path reads via `health.systems[id]`) must be resolved into scope. It is the trigger's context system by default; list additional system ids in `spec.uses_state` for cross-system rules.

For full per-variant semantics - including overnight window wrapping, scope path resolution, and dwell behavior - see the [Automation primitives reference](/checkstack/developer-guide/backend/automations/primitives/) (Conditions section).

The polymorphic config blocks document themselves in the editor: each `triggers[].config` shows the schema for the chosen `triggers[].event`, and each `actions[].config` shows the schema for the chosen `actions[].action`. The same per-variant docs appear in the GitOps file reference, so you can discover the exact fields a trigger or provider action expects without leaving the UI.

The optional `metadata.labels.group` label sets the automation's grouping label (the same field as the UI group picker), which organizes the automations list into collapsible sections. It is a row-level field, not part of the `spec` definition. Omit it (or leave it blank) to keep the automation in the implicit "Ungrouped" bucket.

### `kind: Environment` (catalog)

An instance-wide environment: a free-form set of custom fields (baseUrl, region, tier, ...) that any system can belong to. The custom fields live under `spec.fields` as arbitrary key/value pairs.

```yaml
apiVersion: checkstack.dev/v1
kind: Environment
metadata:
  name: production
  title: Production
  description: Live production traffic
spec:
  fields:
    baseUrl: https://api.example.com
    region: eu-west-1
    tier: "1"
```

On reconcile the environment is upserted by provenance entity ID, so renames preserve identity. `spec.fields` replaces the environment's custom-field set on every reconcile (GitOps is the source of truth; manual edits to a managed environment are blocked). Omit `spec.fields` to clear all custom fields.

### `kind: Group` (catalog)

A named collection of systems, such as a team or a product area. A group has no fields of its own: its name comes from `metadata.title` (or `metadata.name` when there is no title), and systems join it with the `groups` namespace of the `System` kind (see [`System.groups`](#systemgroups-catalog)).

```yaml
apiVersion: checkstack.dev/v1
kind: Group
metadata:
  name: payments
  title: Payments
spec: {}
```

`spec` is required but has no fields, so write `spec: {}`. `metadata.description` is not used by groups. On reconcile the group is created with its title as the name, or renamed in place when `metadata.title` changes (it keeps its id and its members). Removing the manifest leaves the group listed as no longer in Git, or deletes it with deletion policy `auto`; its systems stay but leave the group.

## Built-in extensions

Extensions add namespaced fields to an existing kind. They appear under `spec.<namespace>:` in the descriptor.

### `Healthcheck.anomaly` (anomaly)

Per-healthcheck anomaly defaults. Replaces the full template-level `AnomalySettings` record on every reconcile (GitOps is the source of truth; UI edits to managed entities are blocked).

```yaml
apiVersion: checkstack.dev/v1
kind: Healthcheck
metadata: { name: payment-db-check }
spec:
  strategy: healthcheck-postgres.postgres
  intervalSeconds: 60
  config:
    host: db.internal
    port: 5432
    database: payments
    user: monitor
    password: "${{ secrets.payment-db-password }}"
  anomaly:
    enabled: true
    baselineWindow: "7d"
    notify: true
    fieldOverrides: # keyed by the result field
      latencyMs: { sensitivity: low, driftThreshold: 4 }
```

`baselineWindow` is a number of hours, days or weeks: `24h`, `7d`, `2w`. A key of `fieldOverrides` is the plain field name, which applies to that field of every check item, or a field path such as `collectors.healthcheck-http.request.latencyMs` for one item type.

A field's `sensitivity` is a level, from most to fewest alerts: `very-high`, `high`, `normal`, `reduced`, `low`, `very-low`, `minimal`. Older files that still use a number (the band multiplier, 0.5 to 3) keep working: the number is read as the nearest level.

### `System.healthchecks` (healthcheck)

Bind health checks to a system, with optional threshold and notification overrides.
The list is the desired set: a check that is no longer listed is unassigned, and
`healthchecks: []` unassigns every check. Omitting the namespace leaves the
assignments untouched.
A field you leave out follows the check's `assignmentDefaults` (see below), or
the platform default when the check sets none. A field you set is an override
for this system and survives a change of the defaults.

```yaml
apiVersion: checkstack.dev/v1
kind: System
metadata: { name: payment-api }
spec:
  healthchecks:
    - ref: { apiVersion: checkstack.dev/v1, kind: Healthcheck, name: payment-db-check }
      degradedThreshold: 2
      unhealthyThreshold: 5
      recoverySeconds: 600
      notificationPolicy:
        suppressDeEscalations: true
```

`recoverySeconds` is how long the check must stay healthy before its problem
closes and the recovered notification is sent: 60 (1 minute) to 86400 (24
hours). Omit it to follow the check's default, which is Automatic unless the
check sets one: twice the check interval, between 2 and 30 minutes. A failure inside the recovery time continues the same problem and
sends nothing.

The `notificationPolicy` block is per assignment - different checks on the
same system are fully independent. An omitted policy follows the check's
default, then the platform default.

`suppressDeEscalations` skips the notification when a problem gets less
severe (unhealthy to degraded) but is still open.

> [!NOTE]
> Flapping thresholds are not part of `notificationPolicy`. Flapping is
> detected in the automation engine by the trigger `window:` rate gate over
> the `healthcheck.system_health_changed` event (`count` / `minutes`), so the
> threshold lives next to the automation that reacts to it. See
> [Build auto-incident automations](/checkstack/user-guide/guides/customise-auto-incident/).
> A persisted `flappingTrigger` key on an old policy is ignored on read.

#### Check-level defaults

Set `assignmentDefaults` on the `Healthcheck` to configure every system that
uses it at once. Each system follows the defaults for the fields its
`healthchecks` entry leaves out; changing a default updates those systems on
the next sync. Retention is not set in the `System` entry: a system keeps the
retention it follows or overrides in the UI.

```yaml
apiVersion: checkstack.dev/v1
kind: Healthcheck
metadata: { name: payment-db-check }
spec:
  strategy: healthcheck-postgres.postgres
  intervalSeconds: 60
  config:
    host: db.internal
    port: 5432
    database: payments
    user: monitor
    password: "${{ secrets.payment-db-password }}"
  assignmentDefaults:
    stateThresholds:
      mode: consecutive
      degraded: { minFailureCount: 3 }
      unhealthy: { minFailureCount: 6 }
    recoverySeconds: 300
    includeLocal: true
    retentionConfig:
      rawRetentionDays: 14
      hourlyRetentionDays: 60
      dailyRetentionDays: 730
```

### `System.dependencies` (dependency)

Declares upstream system dependencies. The reconciler diffs the declared edges against the persisted ones where this system is the source, then applies create / update / delete to converge. Refs that resolve to the source system itself are rejected.

```yaml
apiVersion: checkstack.dev/v1
kind: System
metadata: { name: payments-api }
spec:
  dependencies:
    - targetRef: { apiVersion: checkstack.dev/v1, kind: System, name: payments-db }
      impactType: critical # informational | degraded | critical
      transitive: false # follow multi-hop chains?
      label: "primary store" # optional
```

The Dependency Map UI disables Add/Edit/Delete for the source system's upstream edges; downstream edges are gated per-row by the *other* system's lock.

### `System.anomaly` (anomaly)

Per-assignment anomaly overrides ("exceptions"), keyed by `healthcheckRef`. Each entry maps to one System to Healthcheck assignment and its `AnomalySettings` partial. The list is the desired set: overrides of a check that is no longer listed are removed, and `anomaly: []` removes them all. Omitting the namespace leaves them untouched. What an entry leaves out follows the health check, also inside a field override.

```yaml
apiVersion: checkstack.dev/v1
kind: System
metadata: { name: payment-api }
spec:
  anomaly:
    - healthcheckRef: { apiVersion: checkstack.dev/v1, kind: Healthcheck, name: payment-db-check }
      enabled: false
      fieldOverrides:
        latencyMs: { sensitivity: minimal }
```

### `System.environments` (catalog)

Attach a system to one or more environments. When the spec lists at least one ref, the reconciler resolves each ref to an environment, associates the system, then prunes any associations not in the spec (desired-set reconcile). The list is the whole truth, so an explicit `environments: []` detaches the system from every environment (the same shape as `System.groups`). Omitting the namespace leaves the current membership untouched.

```yaml
apiVersion: checkstack.dev/v1
kind: System
metadata: { name: payment-api }
spec:
  environments:
    - { apiVersion: checkstack.dev/v1, kind: Environment, name: production }
    - { apiVersion: checkstack.dev/v1, kind: Environment, name: staging }
```

A ref that does not resolve to an existing environment fails the reconcile. Omitting the `environments` namespace leaves the system's current membership untouched. Any list is the desired set, so to detach a system from an environment, list the environments it should keep (an empty list keeps none).

### `System.groups` (catalog)

Put a system into one or more groups. Each entry references a `Group` manifest by its `metadata.name`. On apply the system is added to every listed group and removed from the groups that are not listed (the list is the desired set).

```yaml
apiVersion: checkstack.dev/v1
kind: System
metadata: { name: payments-api }
spec:
  groups:
    - { apiVersion: checkstack.dev/v1, kind: Group, name: payments }
```

A ref that does not resolve to an existing group fails the reconcile. Omitting the `groups` namespace leaves the system's memberships untouched. Any list is the desired set, so `groups: []` detaches the system from every group.

## Check your files

Three tools help you write files that sync on the first try:

- **Validate YAML** in the GitOps file reference (**Settings > Personal > Developer tools**). Paste one or more documents and get every problem at once, with a path, a line, a fix, what a sync would create or update, and the apply order. Nothing is written. Anyone who can read the reference can use it, including team-scoped managers.
- **Editor schemas.** Add `# yaml-language-server: $schema=<your-checkstack-url>/api/gitops/v1/schemas/checkstack.json` as the first line of a file and VS Code (YAML extension) validates and completes it. Per-kind schemas are at `/api/gitops/v1/schemas/<Kind>.json` and an index is at `/api/gitops/v1/schemas/index.json`.
- **AI assistants.** The built-in assistant and external MCP clients can list kinds, read one in full and validate a draft with the same rules.

## GitOps file reference

The **GitOps file reference** (`/settings/developer/kind-registry`) shows every kind registered on your instance with an overview, a page per kind (about, fields with types and constraints, examples you can copy or download, extensions, variants, editor setup) and deep links per kind, including kinds from third-party plugins.

## See also

- [GitOps entity kinds (developer)](/checkstack/developer-guide/backend/gitops/entity-kinds/) - registering custom kinds and extensions as a plugin author.
