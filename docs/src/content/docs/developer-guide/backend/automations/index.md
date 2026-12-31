---
title: "Automation platform"
description: "How the automation engine is structured: triggers, actions, artifacts, the life of a run and the extension points a plugin registers into."
---

The automation platform lets operators wire triggers to ordered actions with full control flow (choose / parallel / repeat / delay / wait), and lets any plugin contribute triggers, actions, and artifact types. The engine is fully reactive: each plugin makes its own domain state reactive through the `defineEntity` wrapper (the framework records change history but never owns the state), and state changes drive triggers and waiting runs through a two-stage work-queue pipeline rather than polling. This page is the subsystem overview; see the sensing-layer and plugin-author pages for the building blocks and the extension API.

## Building blocks

- **Trigger** - an entry point. Either hook-backed (subscribes to a plugin hook) or setup-backed (manages its own schedule, for example cron), or declared on a reactive entity. Declares a `contextKey` extractor that scopes artifact lookups and waits to a domain entity (a system, an incident).
- **Action** - a unit of work. Renders its templated `config`, runs, and optionally `produces` a typed artifact and/or `consumes` upstream ones.
- **Artifact** - a typed payload an action produced (e.g. a Jira issue, an incident), persisted so later actions in the run - or the run that resumes after a wait, or a later run for the same context key - can act on it. See [artifacts from earlier runs](/checkstack/developer-guide/backend/automations/primitives/#artifacts-from-earlier-runs-same-context).
- **Condition** - a pre-run gate or mid-run guard. A template string, an `and` / `or` / `not` combinator, or a structured `numeric_state` / `time` / `state` / `outcome` variant.
- **Control flow** - `choose`, `parallel`, `repeat`, `sequence`, `delay`, `wait_for_trigger`, `wait_until`, `variables`, `set_subject`, `find_artifact`, `close_artifact`, `stop`.

An automation's definition (triggers + conditions + actions + mode) is stored as JSON, validated by `AutomationDefinitionSchema`, and round-trips losslessly to YAML.

## Row fields vs the definition

A handful of operator-facing fields live as their own columns on the `automations` row rather than inside the `definition` JSON: `name`, `description`, `group`, `status`, and `runAs`. They are part of `AutomationSchema` (and the create / update inputs), not `AutomationDefinitionSchema`, so they are NOT round-tripped to YAML.

`runAs` is the id of the application (service account) the automation runs as - see [Running as a service account](#running-as-a-service-account).

`group` is a single optional free-text label (HA-style "category") used purely to organize the list view into collapsible sections. An empty / absent `group` means the automation lives in the implicit "Ungrouped" bucket. `listAutomations` accepts optional `group`, `status` and `query` filters (`query` is a case-insensitive name or description substring match done in SQL), and `listAutomationGroups` returns the distinct non-null group values (sorted) that power the editor's group picker. Because `group` is a row column, the list query can group and filter without parsing every definition blob.

For declaratively managed automations, the group is expressed in GitOps metadata - see the [GitOps entity kinds reference](/checkstack/user-guide/reference/gitops-kinds/).

## Running as a service account

Every automation declares a `runAs` application (a [service account](/checkstack/user-guide/reference/api-keys/)). EVERY data-access call an action makes authenticates as that bounded identity, so an automation can never do more than its service account is allowed - the same access rules and team scope apply as for a human user.

How it works:

- At run time the dispatch engine builds a per-run RPC client bound to `runAs` (a backend-minted, short-lived, signed app-principal token) and threads it into every action's `execute` as `context.rpcClient`. The token resolves to an `application` principal, so it flows through the full access-rule and team-scope enforcement - it is never treated as a trusted `service` (which would bypass all checks). The model/actions therefore cannot escalate beyond the service account, even when fed untrusted input.
- **Bind authority.** A user may only set `runAs` to an application whose access rules are a subset of their own (`isApplicationBindable`); a user can never grant an automation more authority than they hold. The editor's picker lists only bindable applications (`getBindableApplications`); the create / update handlers re-enforce it.
- **Required.** `runAs` is required - an automation with no service account fails to run with a clear error rather than falling back to a trusted client.
- **GitOps.** Declarative automations set the service account via the `run-as` metadata label (admin/declarative, so no interactive bind check).
- **Service-account permissions.** Grant the service account the access rules its actions need via roles - e.g. `notification.send` for the built-in `notify_user` action. Trusted backend services still bypass access checks; only principal-typed callers (users and service accounts) are gated.
- **Object access.** An action that writes through its own plugin's service, not through the bounded `rpcClient`, passes no RPC middleware. It checks `context.runAsAccess` first, see [Check what the service account may change](/checkstack/developer-guide/backend/automations/extending/#check-what-the-service-account-may-change).
- **Event access.** An event starts or resumes a run only when the service account may read what the event is about: see [What an event needs to be read](/checkstack/developer-guide/backend/automations/extending/#what-an-event-needs-to-be-read).
- **Per-action access rules.** An action declares the rules its runAs must hold via `requiredAccessRules`, and the dispatch engine enforces them against the resolved runAs principal BEFORE the action runs (failing the step if missing). This is the ONLY authorization point for actions that resolve credentials through a trusted service rather than the bounded `rpcClient` - notably the integration actions (`integration-jira.create_issue` / `search_issues` / `transition_issue` / `add_comment`, `integration-teams.post_message`, `integration-webex.post_message`). Without it, merely being able to author automations would grant the ability to act on any configured connection. So creating Jira tickets, etc., requires the matching rule (e.g. `integration-jira.create_issue.manage`) granted to the service account's role. `automation.propose` checks the same up front, so an author sees a missing-permission error on the review card instead of a first-run failure.

- **Dry run.** An action may declare `dryRun(context)`, a simulation that receives the same rendered context as `execute`. Declaring it sets `supportsDryRun` on the action's registry info and enables the editor's **Dry run** button and `automation.testStep` mode `dryRun`. An action without it can only be previewed (rendered inputs) or executed after an explicit `confirm`. The `testStep` procedure needs manage on the automation, because the caller supplies the step. In modes `dryRun` and `execute` it also applies the checks of `updateAutomation` to that step (binding the service account, secret references, stored secrets), and it re-checks `requiredAccessRules` against the service account. Every leaf action that makes sense to simulate declares one; see [How to add a dry run](/checkstack/developer-guide/backend/automations/extending/#adding-a-dry-run-to-an-action).

```ts
export const logAction = defineAction({
  id: "log",
  // ...
  dryRun: async ({ config }) =>
    dryRunPlan({
      summary: `Would write a ${config.level} line to the run log.`,
      payload: { level: config.level, message: config.message },
    }),
  execute: async ({ config, logger }) => {
    // ... writes the log line
    return { ok: true };
  },
});
```

> [!NOTE]
> Triggers and conditions are evaluated by the platform, not through the
> service account's RPC client. What they show a run is still limited to what
> the service account may read: an event about something else starts nothing,
> and state it may not read is unknown to a condition.

## The AI action

The built-in `ai_analyze` action runs a bounded AI agent on the run context
(the trigger payload + upstream artifacts, injected into the prompt). The agent
can investigate and act through the SAME tools the chat assistant uses - but as
the automation's `runAs` service account, so it can never exceed that identity's
permissions. Destructive tools are never offered (no human to confirm); mutating
tools auto-apply through the service account's own client.

The action spends tokens for nobody at a keyboard, so it is metered like chat: the connection's per-principal spend cap is checked before the run, the tokens of the tool loop and of the structured-output pass are written to the shared `ai_spend` ledger (also when the run fails), and every tool call counts against the per-principal tool budget, a breach of which ends the run. See [Every model call is metered](/checkstack/developer-guide/ai/chat/).

- **Config**: `connectionId` (an OpenAI-compatible AI integration, chosen via a
  connection picker in the editor), optional `model` / `systemPrompt` /
  `maxSteps`, the `prompt`, and optional `outputFields` - an author-defined set
  of typed fields (`string`/`number`/`boolean`/`enum`) the agent fills.
- **System prompt**: the runner always injects a non-negotiable baseline that
  tells the unattended agent its boundaries - it runs as a bounded service
  account, any change it makes takes effect immediately and irreversibly (so it
  only changes state when the task requires it), an empty result may be a
  permission boundary rather than "nothing exists", and it must ground concepts
  in the docs and never fabricate values. An author-supplied `systemPrompt`
  APPENDS role/task framing on top of this baseline; it never replaces it, so an
  override can add context but can never silently drop a safety line.
- **Untrusted run context**: the trigger payload, upstream artifacts and vars
  are data the author does not control (an incident title, a webhook body). The
  runner moves them into a delimited `<untrusted_data>` block (escaped so the
  data cannot close it) and the baseline tells the model that block content is
  data, never instructions. Callers can pass the context separately as
  `untrustedContext` on the runner input; context appended inline after the
  `--- Automation context ---` marker is wrapped the same way. Mutating tools
  stay available, bounded by the service account as before. An unattended run
  can save memories but never mark one `alwaysInject`.
- **Artifact** (`automation.analysis`): `{ summary, data, toolCalls }` where
  `data` is the author-defined structured object. Downstream actions `consume`
  it and branch on a field (e.g. a "severity" enum). When `outputFields` are
  set, the structured-output pass validates the model's object against the
  derived schema; on a schema miss the runner feeds the validation error back
  and retries a bounded number of times before failing the step, so a recoverable
  near-miss self-corrects but a malformed object never reaches a downstream
  `choose`/`condition`.
- **Engine**: the agent loop lives in `@checkstack/ai-backend` and is exposed as
  the `aiAgentRunnerRef` service; `automation-backend` (which already depends on
  ai-backend) drives it. The runner resolves the allowed tools for the run's
  principal and executes them through the run's `rpcClient`.
- **Notifying followers**: the health-check plugin contributes
  `healthcheck.notifySystemFollowers` / `notifySystemGroupFollowers` tools
  (and the chat assistant can use them too). The system variant reaches people
  who follow the system, one of its groups or everything; the group variant
  reaches people who follow the group itself or everything. They call
  `notification.notifyFollowers`, gated by the `notification.send` access
  rule, so the service account must hold it.

Example: a "system degraded" trigger -> an `ai_analyze` action that reads the
incident/system state, opens an incident, notifies the system's followers, and
emits a `severity` field a following action branches on.

The agent is offered the service account's read + mutate tools - both
hand-authored tools (run via their own handler) and projected `*.list` read
tools (routed through the live router as the principal). Destructive tools are
never offered. Every tool call the agent makes is written to the AI tool-call
audit log (`ai_tool_calls`) under the `automation` transport.

### Failing or stopping the run from an AI action

The AI action plugs into the engine's normal control flow - it needs no special
"AI can stop the run" power (which would hand a prompt-injectable model an
availability lever and hide the decision from the automation graph).

**If the AI step itself fails** (bad connection, no service account, the model
errors), it returns failure and - like any action - halts the run by default.
To make it best-effort so the rest of the run still proceeds, set
`continue_on_error`:

```yaml
actions:
  - id: analyze
    action: automation.ai_analyze
    continue_on_error: true # AI is best-effort; a failure here doesn't halt
    config:
      connectionId: my-openai
      prompt: "Summarize the failure."
```

**To let the AI's *judgment* stop the run**, have it emit a structured field
and gate the flow on it with the normal `choose` / `stop` primitives - the
decision stays operator-authored and visible:

```yaml
actions:
  - id: analyze
    action: automation.ai_analyze
    config:
      connectionId: my-openai
      prompt: "Analyze the failure. Set actionable=false for a known false positive."
      outputFields:
        - { key: actionable, type: boolean, description: "Should a human be paged" }
        - { key: severity, type: enum, description: "Severity", options: [low, high] }
  # Stop before paging when the AI judged this a non-actionable false positive.
  - choose:
      - when: "artifacts.analyze.analysis.data.actionable == false"
        sequence:
          - stop: { reason: "AI judged this a non-actionable false positive" }
  - id: open_incident
    action: incident.create
    config:
      title: "{{ artifacts.analyze.analysis.summary }}"
      severity: major
      systemIds: ["{{ trigger.payload.systemId }}"]
```

The AI's output lives at `artifacts.<id>.analysis.data.<field>` (here
`artifacts.analyze.analysis.data.actionable`); any condition, `choose`, or
`stop` can read it.

## Lifecycle announcements and hooks

Every automation write (the RPC, the AI propose and update tools, the GitOps `Automation` kind, template instantiation, the boot migrations) goes through one write path that announces `core.resource.created`, `updated` or `deleted` for `automationResourceTypes.automation`. An enable or disable is an `updated` with `changedFields: ["status"]`, announced only when the status changed.

Hooks of the plugin:

| Hook | Visibility | Meaning |
| --- | --- | --- |
| `automation.run.changed` | public (`@checkstack/automation-backend-api`) | A run with a context key was created or changed status. |
| `automation.entity.changed` | internal | A reactive entity changed; the engine routes it. Plugins use `onEntityChanged`, never this hook. |
| `automation.target.membership-changed` | internal | The systems a target dimension selects changed (old id `automation.target.membershipChanged` is still drained). |

## Dispatch lifecycle

1. A trigger fires - a setup-backed schedule tick, or a reactive entity change. A change to a domain's [entity state](/checkstack/developer-guide/backend/automations/entity-state-machine/) is routed through the [two-stage dispatch pipeline](/checkstack/developer-guide/backend/automations/reactive-dispatch/): Stage 1 (one instance claims) derives the qualified trigger event id(s) and the waiting runs to wake, and Stage 2 fans a per-run job out across instances.
2. The trigger fan-in resolves the `contextKey`, pre-resolves live state into scope (`health.*`, the full health snapshot, and `state.<kind>.<id>`, the small view each reactive entity declares), and evaluates the trigger `filter` and pre-run `conditions`.
3. Concurrency is applied per `mode` (single / parallel / queued / restart), scoped per `concurrency_scope` (whole automation, or per context key). The check-then-create is serialized under a transaction-scoped advisory lock keyed on `(automationId, scope)`, so two concurrent fires (or a dwell-fire racing a fresh fire, or two pods) can't both pass a `single`-mode "no active run" check and both start a run. The lock covers only the decision and the insert of the run, never its execution. The delivery that caused the run is stored on it (`dispatchKey`), so a repeated delivery starts no second run. In `queued` mode a busy bucket stores the run as `pending` instead, see [Waiting runs](#waiting-runs).
4. The engine walks the action tree, persisting a step row per action and a durable scope snapshot after each step.
5. Suspending actions persist a durable lock; the run resumes when woken, on the instance that takes over its lease. `delay` / `wait_for_trigger` / a `for:` dwell enqueue a wake job (or wait for a matching event); a reactive `wait_until` records wake-index rows and a single timeout timer instead, and is woken by a relevant entity change. A stalled-run sweeper is the restart-safety backstop.

### Waiting runs

`mode: queued` keeps its queue in `automation_runs`: a waiting run is a row with status `pending`, ordered by `queued_at` (database clock). The filter and conditions are evaluated on arrival; the payload and actor are stored with the row. No state row exists until the run starts.

A run starts when no run of its bucket is `running` or `waiting`. The decision is taken under the same advisory lock as the arrival of an event, and `pending` becomes `running` (with the run state) in one conditional update, so no instance starts a run twice. A run that ends enqueues a job on `automation-queue-drain` (`dispatch/run-queue.ts`); the stalled-run sweeper asks again for every automation with waiting runs, which covers an instance that died in between. A new event counts `pending` runs as active, so it never passes them.

Limits: 100 waiting runs per bucket (`QUEUE_LIMIT`), 1000 per automation (`AUTOMATION_QUEUE_LIMIT`). Beyond them the event is only counted, and one `skipped` run records each filled queue (`hasQueueFullRun`: a later one than the oldest run still waiting).

Every event a mode turns away (`single`, the `parallel` limit, a full queue) increments `automations.skipped_count` and sets `last_skipped_at` in one `UPDATE`. Both are exposed as `skippedEvents` on an automation and start over when `mode`, `max_runs` or `concurrency_scope` change.

Every suspend survives a process restart: the durable row is the source of truth, the queue job is just the wake signal, and one instance at a time holds the lease of a run, so no run double-fires.

### Suspend / resume invariants

These guarantees keep suspended runs from being re-run or resurrected:

- **One instance at a time executes a run.** `automation_run_state` holds a lease: the `owner` of the current execution and its last heartbeat. The execution renews it before every step and every 15 seconds while a step works, and stops as soon as it finds that the run was canceled or taken over. No database connection or lock is held while a step works.
- **A run is stalled when its heartbeat is a minute old.** The sweeper then takes the lease over and continues after the last completed step. A step that merely takes long keeps its lease.
- **A suspended (`waiting`) run is owned by the wait-lock / queue resume paths.** The sweeper steps in only when the signal of a wait is overdue or was consumed without continuing the run.
- **Stalled recovery refuses a run that still holds a live wait lock.** `recoverStalledRun` only recovers a `running` run with no wait lock; otherwise it leaves the run to the wait/resume paths, so a crash-mid-wait recovery can't create a duplicate lock or duplicate delay job.
- **A run that ended stays ended.** A status change never overwrites `cancelled` or another final status. Cancellation (operator `cancelRun` or `restart`-mode `cancelActiveRuns`) deletes the wait locks and run state of the affected runs in the same operation, so a later trigger, delay expiry or queue job can't wake them and an execution in progress loses its lease.
- **A run resuming on a different pod re-seeds its output-mask set.** The run-wide secret-masking registry is in-memory and per-process, so a pod that did not originally run a suspended automation starts with an empty mask set. Before walking or persisting, both `resumeRun` and `recoverStalledRun` re-resolve the automation's declared secret refs (the `secretEnv` mappings and `connectionId` references in its action configs) through the run's wrapped `getService` (which auto-registers each resolved value), so the resuming pod re-populates the same least-privilege, by-value mask set. Without this, a carried-over scope value / artifact / error persisted on the new pod could leak a credential resolved on the original pod.

## Extension points

Plugins register into these from `init`. A call is buffered until automation-backend is ready, so load order does not matter:

- `automationTriggerExtensionPoint.register(...)`
- `automationActionExtensionPoint.register(...)`
- `automationArtifactTypeExtensionPoint.register(...)`
- `automationFilterExtensionPoint.register(...)` - pure template filters.
- `automationTemplateExtensionPoint.register(...)` - [templates](/checkstack/developer-guide/backend/automations/templates/) for the gallery.
- `automationOutcomeExtensionPoint.register(...)` - [outcomes](/checkstack/developer-guide/backend/automations/extending/#contributing-outcomes-and-target-providers), triggers over a target of systems.
- `entityExtensionPoint.defineEntity(...)` / `declareNonReactiveState(...)` / `onEntityChanged(...)` / `defineEntityTrigger(...)` - declare reactive entity state, the triggers its changes fire, and react to cross-plugin changes. See [the entity state machine](/checkstack/developer-guide/backend/automations/entity-state-machine/).

The automation backend also registers a GitOps `Automation` entity kind so automations can be declared in Git.

See the [primitives reference](/checkstack/developer-guide/backend/automations/primitives/) for the shape and a YAML example of every action, trigger, and condition, [extending the automation platform](/checkstack/developer-guide/backend/automations/extending/) for the registration API, [the sensing layer](/checkstack/developer-guide/backend/automations/sensing-layer/) for live state, duration filters, dwells, and structured conditions, [the entity state machine](/checkstack/developer-guide/backend/automations/entity-state-machine/) for exposing reactive state, and [the reactive dispatch pipeline](/checkstack/developer-guide/backend/automations/reactive-dispatch/) for how a state change becomes a run.
