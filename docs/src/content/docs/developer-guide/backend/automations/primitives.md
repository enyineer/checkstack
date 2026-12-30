---
title: "Automation primitives reference"
description: "Reference for every automation building block: control-flow actions, triggers and conditions, each with a YAML example that validates."
---

This page is the canonical per-primitive reference for an automation `definition`. Every action, trigger, and condition is listed with its shape and a YAML example that validates. The visual editor and the YAML view round-trip losslessly, so anything here is also editable in the builder. For the runtime semantics behind these shapes, see [the automation platform overview](/checkstack/developer-guide/backend/automations/) and [the sensing layer](/checkstack/developer-guide/backend/automations/sensing-layer/).

## Definition shape

An automation definition is `triggers` + optional `conditions` + ordered `actions`, plus run-control fields. Actions are discriminated by which key is present (`action`, `choose`, `parallel`, `sequence`, `delay`, `repeat`, `variables`, `condition`, `stop`, `wait_for_trigger`, `wait_until`, `set_subject`, `find_artifact`, `close_artifact`).

```yaml
name: "Page on sustained latency"
mode: single                     # single | parallel | queued | restart
concurrency_scope: context_key   # automation (default) | context_key
max_runs: 10                     # only used by parallel and queued
triggers:
  - event: healthcheck.numeric_state
    config: { field: latencyMs, above: 500 }
    for: { minutes: 10 }
conditions:
  - time:
      after: "08:00"
      before: "20:00"
actions:
  - id: notify
    action: notification.send
    config:
      userId: "<user id>"
      title: "Latency is high"
      body: "{{ trigger.payload.systemId }}"
```

Every action also accepts these shared fields:

- `id` - a stable identifier, used to reference the action's artifacts (`artifacts.<id>.<name>`) and to read it in run logs. Required on an action that produces an artifact, such as `incident.create` or `notification.send`; the visual editor fills it in for you.
- `description` - an optional operator note.
- `enabled` - set to `false` to skip the action without deleting it. Defaults to `true`.
- `continue_on_error` - when `true`, a failure in this action does not halt the run. Defaults to `false`.

> [!TIP]
> In the visual builder, `id`, `description`, and `continue_on_error` live under each action's "Advanced" disclosure so the action's own configuration stays the focus. `enabled` is the toggle on the action card header.

### Artifacts from earlier runs (same context)

When a run has a context key (the entity its trigger is about: a system, an incident, a Jira issue), `artifacts.<id>.<name>` is pre-filled at run start with the newest artifact action `<id>` produced **for the same context key in an earlier run** of the same automation. An action that runs again in the current run overwrites its entry, so in-run results always win. Runs without a context key start with no artifacts.

This lets one automation handle an entity's whole lifecycle. The run for "the issue was closed" references the incident that the run for "the issue was created" opened, without searching for it:

```yaml
triggers:
  - { id: jira, event: integration-jira.issue_lifecycle, config: { connectionId: jira, projectKey: OPS } }
actions:
  - choose:
      - when: "trigger.payload.lifecycle == 'opened'"
        sequence:
          - id: open_incident
            action: incident.create
            config: { title: "{{ trigger.payload.issueKey }}", severity: major, systemIds: [payments] }
      - when: "trigger.payload.lifecycle == 'closed' && artifacts.open_incident.incident.incidentId"
        sequence:
          - id: resolve
            action: incident.resolve
            config: { incidentId: "{{ artifacts.open_incident.incident.incidentId }}" }
```

Guard a reference with truthiness (`&& artifacts.<id>...`), not `!= null`: a missing artifact evaluates to `undefined`, and `undefined != null` is `true`.

The editor makes these references discoverable:

- A producing step's card shows its reference (`create → artifacts.open_incident`), and a trigger's card shows its `id`.
- The autocomplete and the **fx** picker list every producing step of the automation, not only the upstream ones. Each artifact row names its source, for example *From step "Create incident" in an earlier run for the same issue*. The inline autocomplete shows that note for the highlighted row below the list.

Name producing steps after what they create (`open_incident`, `file_ticket`), so references read as plain language.

### Consumed artifacts (`consumes`)

An action that declares `consumes` (for example `incident.resolve`) receives the newest matching artifact without a template reference. Which artifacts qualify depends on the run's context key:

| Run | Artifacts handed to a consuming action |
|-----|----------------------------------------|
| With a context key | The newest artifact of the type for that context key, from this run or an earlier run of the automation. |
| Without a context key | Only artifacts produced earlier in THIS run. An earlier run's artifact is never handed over: with nothing to correlate on, it could belong to another system's incident. |

An action that runs before any producer in a run without a context key gets nothing for that type and falls back to its own config.

### Artifact identity (`key`)

Every artifact row stores a `key`: what the artifact is about. The engine sets it when the artifact is recorded:

1. the key the action returned (`ActionResult.artifactKey`), when it set one;
2. else the run's system, when the run's subject is exactly one system;
3. else the run's context key;
4. else none (`null`).

`key` is exposed on `AutomationArtifactSchema` and is what `find_artifact` matches.

### Open and closed artifacts

An artifact is open while `closed_at` is null. The lookups above (earlier-run seeding and `consumes`) and `find_artifact` with `state: open` skip closed artifacts. An artifact closes in two ways:

- **Its type's lifecycle.** A type that declares `closesWhen` (see [extending automations](/checkstack/developer-guide/backend/automations/extending/)) ties each artifact to one entity of the owning plugin. When that entity reaches a final state (the incident is resolved or deleted, the maintenance window completes or is canceled), every open artifact tracking it closes. One pod handles each entity change (work-queue delivery), the close is one set-based `UPDATE`, and a boot reconcile closes artifacts whose entity finished while no pod was listening.
- **A `close_artifact` step** (below).

### Artifact retention

Finished runs (`success`, `failed`, `cancelled`, `skipped`) are deleted, with their steps and artifacts, once they are older than the run retention (default 90 days, **Settings > Organization > Automation settings**). A pending, running or waiting run is never deleted. A run is also kept, whatever its age, while it holds:

- an open artifact of a lifecycle type (it closes when its entity finishes, then normal retention applies);
- the newest open artifact for its automation, type and `key` (what `find_artifact` returns);
- the newest open artifact for a context key, per action id or per artifact type (what earlier-run seeding and `consumes` return).

Other open artifacts (a sent notification, a webhook delivery) never close, so they do not hold their run once a newer one for the same key exists. See [retention and limits](/checkstack/user-guide/reference/retention-and-limits/#automation-run-retention).

## Control-flow actions

### action

Calls a registered action by its namespaced id (`plugin.action_name`) and renders its templated `config`.

```yaml
actions:
  - id: open_incident
    action: incident.create
    config:
      title: "{{ trigger.payload.systemName }} is down"
      severity: critical            # minor | major | critical
      systemIds: ["{{ trigger.payload.systemId }}"]
```

### choose

`if` / `elif` / `else` branching. Each clause has a `when` condition and a `sequence` that runs when it is the first matching clause. The optional `else` runs when no clause matches.

```yaml
actions:
  - choose:
      - when: "trigger.payload.severity == 'critical'"
        sequence:
          - id: page
            action: notification.send
            config: { userId: "<user id>", title: "Critical", body: "Paging on-call" }
      - when: "trigger.payload.severity == 'major'"
        sequence:
          - id: warn
            action: notification.send
            config: { userId: "<user id>", title: "Major", body: "For your information" }
    else:
      - action: automation.log
        config: { message: "Logged only" }
```

### parallel

Fans out actions concurrently and waits for all of them. Each branch is itself an action - wrap multi-step branches in a `sequence`.

A `stop`, or a `condition` that does not hold, ends the branch it is in at once. The other branches still come to their end, waits included, and then the run stops: nothing after the `parallel` runs. To guard one branch without ending the run, use `choose`.

```yaml
actions:
  - parallel:
      - id: notify
        action: notification.send
        config: { userId: "<user id>", title: "Investigating", body: "A check failed" }
      - sequence:
          - id: open_incident
            action: incident.create
            config:
              title: "Investigate"
              severity: minor
              systemIds: ["{{ trigger.payload.systemId }}"]
          - id: confirm
            action: notification.send
            config: { userId: "<user id>", title: "Incident opened", body: "See Checkstack" }
```

### sequence

Wraps an ordered list of actions as a single action. Useful as a multi-action branch inside `parallel` / `choose`, or to give a group one `id` and one `continue_on_error`. The shared fields sit next to `sequence`, not inside it.

```yaml
actions:
  - id: triage
    continue_on_error: true
    sequence:
      - id: open_incident
        action: incident.create
        config:
          title: "Triage"
          severity: minor
          systemIds: ["{{ trigger.payload.systemId }}"]
      - id: notify
        action: notification.send
        config: { userId: "<user id>", title: "Triage started", body: "See the incident" }
```

### delay

Sleeps for a fixed or templated number of seconds (max 86400). The run suspends durably and resumes when the delay elapses.

```yaml
actions:
  - variables: { cooldown: 120 }
  - delay: { seconds: 300 }            # five minutes
  - delay: { template: "{{ variables.cooldown }}" }
```

### repeat

Loops a `sequence` in one of four modes. `repeat.index` is exposed in every mode; `for_each` also exposes `repeat.item`.

- `count` - run the sequence a fixed number of times.
- `for_each` - a bare expression that yields a list (no `{{ }}`), for example `trigger.payload.systemIds`; run once per item.
- `while` - evaluate a condition before each iteration; stop when false.
- `until` - evaluate a condition after each iteration; stop when true.

`while` / `until` accept an optional `max_iterations` (defaults to 1000) as a safety net.

```yaml
triggers:
  - event: incident.created
actions:
  - repeat:
      count: 3
      sequence:
        - id: remind
          action: notification.send
          config: { userId: "<user id>", title: "Reminder {{ repeat.index }}", body: "Still open" }
  - repeat:
      for_each: "trigger.payload.systemIds"   # a bare expression, no {{ }}
      sequence:
        - action: automation.log
          config: { message: "Affected: {{ repeat.item }}" }
  - repeat:
      while: "health.system.status != 'healthy'"
      max_iterations: 20
      sequence:
        - wait_until:
            condition: "health.system.status == 'healthy'"
```

### variables

Defines local scoped values for downstream actions. Values can be literals or templates; templates render at execution time and the rendered value is stored under the variable name. Read them as `variables.<name>` (`var` exists only in script steps).

```yaml
actions:
  - variables:
      threshold: 500
      summary: "{{ trigger.payload.systemName }} is {{ trigger.payload.newStatus }}"
  - id: notify
    action: notification.send
    config: { userId: "<user id>", title: "{{ variables.summary }}", body: "Limit: {{ variables.threshold }} ms" }
```

### condition

A mid-run guard. If the condition is false the run halts (unless `continue_on_error: true`). Accepts any condition shape - a template string or a structured variant.

```yaml
actions:
  - condition: "health.system.status == 'unhealthy'"
  - id: open_incident
    action: incident.create
    config:
      title: "Confirmed unhealthy"
      severity: critical
      systemIds: ["{{ trigger.payload.systemId }}"]
```

### stop

Explicitly halts the run, with an optional `reason` and an `error` flag. `error: true` marks the run as failed.

```yaml
actions:
  - choose:
      - when: "health.system.in_maintenance"
        sequence:
          - stop: { reason: "System in maintenance window" }
  - id: open_incident
    action: incident.create
    config:
      title: "Real outage"
      severity: critical
      systemIds: ["{{ trigger.payload.systemId }}"]
```

### wait_for_trigger

Suspends the run until a matching event arrives, with an optional timeout (max 30 days). `context_key` defaults to the triggering event's context key, so a wait inside an `incident.created` run matches the `incident.resolved` event for the same incident. In a run about something else (a system), name the incident to wait for with `context_key`, as below. Any trigger works, hook-backed or entity-driven (an entity change that fires the event, such as `maintenance.updated`, resumes the wait). An outcome id such as `healthcheck.system_recovers` is not an event and is rejected; wait for an outcome with `wait_until` on an outcome condition.

```yaml
actions:
  - id: open_incident
    action: incident.create
    config:
      title: "Outage"
      severity: critical
      systemIds: ["{{ trigger.payload.systemId }}"]
  - wait_for_trigger:
      event: incident.resolved
      context_key: "{{ artifacts.open_incident.incident.incidentId }}"
      timeout_seconds: 86400
  - id: notify
    action: notification.send
    config: { userId: "<user id>", title: "Resolved in time", body: "The incident is resolved" }
```

### wait_until

Suspends the run until a condition becomes true, woken reactively by a relevant entity change (no polling). The condition counterpart to `wait_for_trigger`. If the condition is already true when reached, the run continues without suspending.

```yaml
actions:
  - id: open_incident
    action: incident.create
    config:
      title: "{{ trigger.payload.systemName }} is down"
      severity: critical
      systemIds: ["{{ trigger.payload.systemId }}"]
  - wait_until:
      condition: "health.system.status == 'healthy'"
      timeout_seconds: 3600        # wait up to 1h
      continue_on_timeout: true    # default; false = fail the run on timeout
  - action: incident.resolve
    config: { incidentId: "{{ artifacts.open_incident.incident.incidentId }}" }
```

> [!NOTE]
> `wait_until` is reactive: at suspend time the engine extracts the `state.*` refs the condition reads and wakes the run when a matching entity change arrives, then re-evaluates the full condition. See [the reactive dispatch pipeline](/checkstack/developer-guide/backend/automations/reactive-dispatch/).

### find_artifact

Looks up the newest artifact of one type and binds it to `artifacts.<id>.<name>` (`<name>` is the type id without its plugin prefix), exactly like a producing step. The step needs an `id`.

```yaml
- id: open_issue
  find_artifact:
    type: integration-jira.issue   # a registered artifact type (listArtifactTypes)
    from: this_automation          # this_automation (default) | any_automation | <automation id>
    key: subject                   # subject | a template | omitted (any key)
    state: open                    # open (default) | closed | any
    latest: true                   # the newest match (the only mode)
```

| Field | Meaning |
|-------|---------|
| `type` | The qualified artifact type. Validation rejects an unknown type. |
| `from` | `this_automation` searches this automation only. `any_automation` searches every automation the run-as account can read (`automation.automation.read`, globally or through a team grant). An automation id searches that automation and fails the step when the account cannot read it. |
| `key` | `subject` matches the run's systems (no system: nothing matches, and validation warns). A template renders to one key, or a list for a whole `{{ expr }}`; a template that renders to nothing fails the step instead of matching every key. Omit it to match any key. |
| `state` | `open`, `closed` or `any`. |

A search that matches nothing succeeds and leaves `artifacts.<id>.<name>` empty, so branch on it. The step result (`FindArtifactStepResultSchema`) records what was searched and what matched, and **Explain run** renders it. A found artifact's data is untrusted: `ai_analyze` sees it as context, never as instructions. A find step can feed `set_subject.from` and `close_artifact.artifact`. Earlier-run seeding never pre-fills a find step's binding.

### close_artifact

Closes one artifact of THIS automation, named like any artifact reference:

```yaml
- id: open_issue
  find_artifact:
    type: integration-jira.issue
    key: subject
- close_artifact:
    artifact: "{{ artifacts.open_issue.issue }}"
```

The reference must name an earlier producing or `find_artifact` step (validation checks it). The step closes the row behind the binding; it does nothing (and says why in its result, `CloseArtifactStepResultSchema`) when the reference is empty, the artifact is already closed, or it belongs to another automation.

### Listing artifacts (`automation.listArtifacts`)

`automation.listArtifacts({ automationId?, key?, type?, state = "open", limit = 50, cursor? })` returns `{ items, nextCursor }`: artifacts newest first, each with its `automationName`, `key` and `closedAt`. It is a `listFilter` procedure on the automation read rule, so the caller sees only artifacts of automations they can read (globally or through a team grant), filtered before the page is cut. Page with the returned `nextCursor`. The AI assistant has it as a read tool.

```json
{ "type": "integration-jira.issue", "key": "sys-payments", "state": "open", "limit": 20 }
```

The automation page's **Artifacts** tab (`/automations/:automationId/artifacts`, filters `state`, `type` and `key` in the query string) and the system hub's **Automation records** section (a `SystemTabSectionsSlot` section of the Automations tab, contributed by `catalog-frontend` with `listArtifacts({ key: systemId, state: "open" })`) are both built on it. Automation stays ignorant of the catalog: a key that is a system id is shown as a named link through `AutomationEntityLinkSlot` (`@checkstack/automation-common`), which the plugin owning an entity kind fills with a resolver:

```ts
ext.metadata(AutomationEntityLinkSlot, {
  id: "automation-entity-links",
  metadata: {
    buildLinkResolvers: ({ rpcApi }) => ({
      "catalog.system": async (ids) => {
        const { systems } = await rpcApi.forPlugin(CatalogApi).listSystems({});
        return systemLinksFor({ systems, ids }); // { [id]: { label, href } }
      },
    }),
  },
});
```

## Triggers

A trigger is the entry point. Every trigger has an `event`; built-in triggers also take `config`. Optional per-trigger fields: an `id` (a discriminator for `trigger.id` in `choose` clauses), a gating `filter` expression (a bare expression, no `{{ }}`), a `for:` dwell, and a `window:` rate gate.

Without an `id`, a trigger takes one from its event. Give two triggers different ids when they are schedules (or other set-up triggers) of the same event, or when either uses `for`, `window` or `behavior: first` / `all`: that state is kept by id, and saving refuses a shared one.

### Event trigger with filter

```yaml
triggers:
  - event: healthcheck.system_degraded
    id: payments_degraded
    filter: "trigger.payload.systemId == 'payments-api'"
```

A trigger filter sees only the trigger's own payload (`trigger.payload.*`): no run, variables, or artifacts exist yet when it is evaluated. A `wait_for_trigger` filter is likewise evaluated against the incoming event alone.

#### The condition builder

The visual editor edits a filter as a list of conditions (field, operator, value) joined by **all** (`&&`) or **any** (`||`). The field picker opens on focus with the event's payload fields, so you never type `{{ }}`; value inputs follow the field's schema (a dropdown for enums and booleans, a number input for numbers). The builder stores a plain bare expression, so the YAML / GitOps shape is unchanged:

| Builder operator | Stored expression |
|------------------|-------------------|
| equals / does not equal | `field == value` / `field != value` |
| is less than / at most / greater than / at least | `field < value`, `<=`, `>`, `>=` |
| is one of | `field == a \|\| field == b` (parenthesized under **all**) |
| is none of | `field != a && field != b` (parenthesized under **any**) |
| contains / does not contain | `(field \| contains(value))` / `!(field \| contains(value))` |
| is set / is not set | `field` / `!field` (truthiness) |

```yaml
triggers:
  - event: incident.created
    # Built with: severity "is one of" critical, major AND title "does not contain" test
    filter: '(trigger.payload.severity == "critical" || trigger.payload.severity == "major") && !(trigger.payload.title | contains("test"))'
```

A filter the builder cannot represent (nested groups, comparing two fields, other filters, ternaries) opens in the **Expression** tab and is kept verbatim; switch back to **Conditions** at any time once the expression fits the builder again. The Expression tab autocompletes bare paths as you type, also without `{{ }}`.

The `contains` filter returns `true` when a string contains the substring, or an array contains the value (loose `==` semantics). It never throws: a missing field or any other type yields `false`. Because a pipe binds looser than `&&` / `||`, wrap it in parentheses when combining it with other conditions.

> [!NOTE]
> Health lifecycle events use the underscore trigger ids `healthcheck.system_degraded` / `healthcheck.system_healthy` / `healthcheck.system_health_changed` (the qualified `${pluginId}.${triggerId}`). The reactive `health` entity declares them. See [the entity state machine](/checkstack/developer-guide/backend/automations/entity-state-machine/).

### for: dwell

Fire only if the matched state still holds after a duration. Accepts a single-unit duration (`{ seconds }`, `{ minutes }`, `{ hours }`) or `{ template }` rendering to seconds. Restart-safe and idempotent - a re-fire while armed preserves the original deadline. For `healthcheck.system_degraded` the state holds until the system is healthy again, also when it gets worse in between.

```yaml
triggers:
  - event: healthcheck.system_degraded
    for: { minutes: 30 }
```

### window: rate gate

Fire only after this trigger has fired (post-`filter`) at least `count` times within the trailing `minutes`, scoped per context key (e.g. per system). The engine records each qualifying occurrence in a durable append log and counts rows within the sliding window:

- `refire: every` (default) fires on every occurrence at/over the threshold - it re-fires while the window stays over threshold, so debounce in the automation (`mode: single` + `for:`) if you want "page once".
- `refire: once` fires only on the crossing edge (when the count first reaches `count`) and re-arms naturally as old occurrences age out of the window and the count re-crosses.

The window gate runs AFTER `filter` (so only qualifying occurrences count) and BEFORE `for:` (so the two can compose). The count is read from shared Postgres, so it is identical on every pod; the single occurrence INSERT happens on the one pod that claims the emission from the work queue.

```yaml
triggers:
  - event: healthcheck.check_failed
    window: { count: 5, minutes: 10 }   # 5 check failures in 10 min, per system
actions:
  - id: open_incident
    action: incident.create
    config:
      title: "{{ trigger.payload.systemName }} is failing repeatedly"
      severity: minor
      systemIds: ["{{ trigger.payload.systemId }}"]
```

A single automation covers ALL systems: the count is bucketed per partition key and fires per key, so one automation pages independently for every flapping system without enumerating them. By default the partition is the trigger's built-in context key (`systemId` for health triggers, `incidentId` for incident triggers, and so on).

#### partitionBy

`partitionBy` overrides the dimension the count is bucketed by. It is a bare expression (like `filter`, no `{{ }}`) evaluated against the trigger scope; the result is coerced to a string and used as the partition key.

```yaml
triggers:
  - event: healthcheck.check_failed
    window:
      count: 5
      minutes: 10
      partitionBy: trigger.payload.status     # per-status rate, across all systems
```

- **Omitted (default):** the trigger's built-in context key (e.g. `systemId`) - one window per system.
- **An explicit equivalent of the default** is `partitionBy: trigger.payload.systemId`.
- **A composite key** is just an expression: `partitionBy: trigger.payload.systemId + ":" + trigger.payload.configurationId` (per system-and-check).
- **Fallback:** if the expression evaluates to null / undefined / empty, OR it fails to evaluate, the gate falls back to the built-in context key rather than counting globally (so a typo never collapses every partition into one bucket). Evaluation errors are logged.

### numeric_state trigger (health checks)

Contributed by the health-check plugin (`healthcheck.numeric_state`). Fires when a numeric field of one completed check crosses an `above` / `below` threshold. Pair with `for:` for "above X for Y minutes". `field` is `latencyMs`, or a collector path such as `collectors.http.responseTimeMs`; any other name is refused when you save. Averages and percentiles are not part of one check: read them with a `numeric_state` condition on `health.system.p95_latency_ms`.

```yaml
triggers:
  - event: healthcheck.numeric_state
    config:
      field: latencyMs
      above: 500
    for: { minutes: 10 }
```

### Flapping detection (windowed transition count)

Flapping is just the `window:` rate gate over the raw `healthcheck.system_health_changed` change event, filtered to unhealthy transitions. There is no dedicated flapping trigger or hook - healthcheck emits only the raw per-system aggregated-health change, and the engine does the counting. Use `refire: once` so a flapping system pages on the crossing edge rather than on every subsequent transition.

```yaml
triggers:
  - event: healthcheck.system_health_changed
    id: flapping
    filter: 'trigger.payload.newStatus != "healthy"'   # count unhealthy transitions
    window: { count: 3, minutes: 60, refire: once }     # 3 in 60 min, per system
actions:
  - id: open_incident
    action: incident.create
    config:
      title: "{{ trigger.payload.systemName }} keeps failing"
      severity: minor
      systemIds: ["{{ trigger.payload.systemId }}"]
```

> [!NOTE]
> Flapping is PER-SYSTEM (the aggregated `health` entity), not per-check. Trigger `filter` strings are bare expressions (no `{{ }}` wrapper) - the same grammar as a `choose: when` clause.

## Conditions

Conditions are pre-run gates (top-level `conditions`) or mid-run guards (the `condition` action). Beyond raw template strings and the `and` / `or` / `not` combinators, four structured variants are available: `numeric_state`, `time`, `state` and `outcome`. The raw template string stays the escape hatch for anything they do not cover.

### Combinators and expressions

```yaml
conditions:
  - and:
      - "health.system.status == 'unhealthy'"
      - or:
          - "trigger.payload.severity == 'critical'"
          - not: "health.system.in_maintenance"
```

### numeric_state condition

Compare a numeric `value` (a literal, or a template/path resolved against scope) to `above` / `below` bounds. With both, the value must fall in the open band between them.

```yaml
conditions:
  - numeric_state:
      value: "health.system.p95_latency_ms"
      above: 500
```

### time condition

On-call / quiet-hours gating. `after` / `before` are `HH:mm` (24h) local to `timezone` (IANA, defaults to UTC); `weekday` is a list of `0`-`6` (Sunday = 0). An `after` greater than `before` is an overnight window wrapping midnight.

```yaml
conditions:
  - time:
      after: "22:00"
      before: "06:00"
      weekday: [1, 2, 3, 4, 5]
      timezone: "Europe/Berlin"
```

### state condition

True when `entity` (a catalog system id) is in `status`, optionally held for at least `for`. Reads the pre-resolved `health.systems[entity].in_status_for_ms` - no new timer.

```yaml
conditions:
  - state:
      entity: "payments-api"
      status: unhealthy
      for: { minutes: 30 }
```

> [!NOTE]
> The system referenced by a `state` condition's `entity` must be resolved into scope - it is the trigger's context system by default, or listed in the automation's `uses_state`. The visual builder backs this field with a live system picker over the catalog, with a manual-entry fallback so an id not yet in the catalog (or a template) still round-trips.

### outcome condition

Whether a registered state outcome holds for the systems a target selects. The id is the outcome's own id, the one its trigger has: `maintenance.maintenance_starts` as a condition means "the system is in maintenance". `match: any` (the default) passes when at least one member holds, `match: all` only when every member holds.

```yaml
conditions:
  - not:
      outcome:
        id: maintenance.maintenance_starts
        target: { groups: [grp_payments], exclude: { systems: [sys_batch] } }
        match: any
```

See [how outcome conditions resolve](/checkstack/developer-guide/backend/automations/sensing-layer/#outcome).
