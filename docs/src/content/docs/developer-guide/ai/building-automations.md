---
title: Building automations with the assistant
description: How the assistant finds real platform values, picks integration actions or scripts, gates steps and wires artifacts, so a proposed automation saves and runs.
---

The chat assistant can draft a full automation, but a model that guesses at values it should source from the platform produces automations that fail to save or run. Three failure modes recur: an invented `runAs` that does not exist, a hand-rolled HTTP fetch with a placeholder URL or token instead of a configured connection, and a script return value that is never wired downstream. The platform closes all three with discovery tools the model calls before drafting, propose-time validation that rejects the bad cases with actionable messages, and a guidance section, contributed by the automation plugin and included in the prompt whenever an automation tool is available, that steers the model toward the working pattern.

This page describes the end-to-end flow. The two-step gate every mutating tool goes through is documented in [Propose and apply](/checkstack/developer-guide/ai/propose-apply/); the catalog tools the model uses to learn which kinds exist are documented in [Capability catalog tools](/checkstack/developer-guide/ai/capability-catalog/).

## Discover before drafting

The model never drafts an action config from memory. It first introspects the registry, then pulls the exact schema for the action it intends to use, then resolves the real-world values that config needs. All of these tools are `effect: "read"`, so they auto-run with no confirm step.

- `automation.listCapabilities` and `automation.getCapabilitySchema` enumerate the available triggers, actions, and artifact types and return one action's full config schema. See [Capability catalog tools](/checkstack/developer-guide/ai/capability-catalog/).
- `automation.listServiceAccounts` lists the service accounts (applications) the calling user may bind as an automation's `runAs`. The list is filtered by the same `isApplicationBindable` subset check the create and update handler enforces at save time, so every id the model sees is a `runAs` it is allowed to use.
- `automation.listConnections` lists the configured integration connections, grouped by provider, optionally narrowed by a `providerId`. Each entry is a real `connectionId` the model can place in an integration action's config.
- `automation.resolveActionOptions` resolves the valid values for a dynamic-option field (one whose schema carries `x-options-resolver`), fetched live from the connection - see [Resolving dynamic field values](#resolving-dynamic-field-values).

> [!IMPORTANT]
> `runAs` is a service-account (application) id, not a free-form string. Values like `system` or `admin` do not exist and are rejected. The model must pick one returned by `automation.listServiceAccounts`.

`automation.listConnections` discovers connection-capable providers from the action catalog (`automation.listActions`, gated by the same `automation.automation.read` rule the tool itself holds) via each action's `connectionProviderId`, not from the integration plugin's admin-only `listProviders`. It then lists each provider's connections via `integration.listConnectionSummaries`, a name-only endpoint (`{ id, providerId, name }`, no config or secrets) callable by any authenticated principal. So a caller who can read automations but lacks `integration.integration.manage` still gets the real connection ids - not an empty list. Both reads degrade gracefully: a failed catalog fetch yields an empty result and a failed per-provider listing yields an empty connection list for that provider, so the model always gets a usable partial result instead of a hard tool error.

## Prefer an outcome over an event and a filter

When the operator describes what happens to systems ("when any payments system goes down"), the model uses an outcome rather than a raw event plus a filter expression:

- `automation.listCapabilities` lists outcomes with role `outcome_trigger` (the id goes in a trigger's `event`) and `outcome_condition` (the id goes in a condition's `outcome.id`). Each entry carries its domain, the target dimensions it accepts, the behaviors it supports, the condition label and a complete `example` with `REPLACE_WITH_` placeholders. `automation.getCapabilitySchema` returns the outcome's params schema with the same `outcome` and `example` fields. The UI and agents read the same catalog from `automation.listOutcomes` (it also lists condition-only outcomes, flagged `conditionOnly`).
- `automation.searchTargetOptions` finds real system, group, environment and team ids (or names given ids with `ids`), and `automation.previewTarget` reports how many systems a target matches for the caller and how many are hidden.
- Every id in a target must be readable by the CALLER. `validateDefinition`, `createAutomation`, `updateAutomation` and the propose / update dry runs reject an unreadable or unknown id with its path (an update tolerates an id that was deleted after it was saved). GitOps reconcile is trusted and skips this check.
- `createAutomation` and `updateAutomation` (when the definition changed) also reject a step `config` that breaks its action's registered schema, listing every issue with its path, as `validateDefinition` reports it. A step whose action is not registered on this instance is skipped there, so a disabled plugin does not block unrelated edits.
- Validation also returns non-blocking `warnings`: a target that matches no systems, `first` / `all` or a condition over more than 500 instances, `all` over a large or volatile group, and a condition on this run's system that can never see one. The propose and update cards append them.

### Conditions on this run's system

The guidance tells the model to prefer `target: { subject: true }` ("this run's system") over hard-coded systems in conditions, and each `outcome_condition` example uses it with `ifNoSubject: fail`:

- A run's subject is the set of systems it is about. `listCapabilities` shows each trigger's `providesSubject` (`one`, `many` or `none`) in its description, derived from the trigger's payload schema (system entity refs) or, for outcome triggers, from the outcome. `TriggerInfo.providesSubject` carries the same value.
- With `none` (a Jira or schedule trigger), the model adds a `set_subject` step first: `set_subject: { from: "{{ artifacts.<step id>.<name> }}" }` adopts the systems of an artifact (an incident it mirrors), `set_subject: { systems: [...] }` takes ids or templates.
- `ifNoSubject` (`fail` default, `pass`, `stop`) decides what a condition does when the run has no system. Validation rejects `subject` on a trigger target and `ifNoSubject` without a subject target, and warns when a subject condition has no trigger providing a subject and no earlier `set_subject`.
- `previewTarget` accepts `subjectSystems` (an example run's systems) and returns `subject: { resolved, summary }`.

The propose card describes each outcome as a sentence, for example:

```text
When any system in group Payments (Production, 14 systems) goes down for 5 min.
Only if none of this run's systems is in maintenance (if the run has no system, the outcome counts as not holding).
```

An update card adds a before -> after diff of each trigger's `target` and `behavior`. The "Targets and outcomes" guidance section carries the same playbook and the common mistakes (all over a large group, an environment alone, no target). User-facing semantics: [Targets and outcomes](/checkstack/user-guide/guides/targets-and-outcomes/).

## Integrated systems use an integration action

When the target system has a configured integration (Jira, Teams, and so on), the automation must use that integration's action and reference a connection by id. The action resolves the stored credentials at execute time from the connection store; the model never sees or supplies a URL or token.

```json
{
  "id": "file_ticket",
  "action": "integration-jira.create_issue",
  "config": {
    "connectionId": "conn-jira-prod",
    "projectKey": "OPS",
    "summary": "{{ trigger.payload.title }}"
  }
}
```

The `connectionId` here comes from `automation.listConnections`. A hand-rolled fetch against `jira.example.com` with a placeholder token is exactly the anti-pattern this replaces.

### Resolving dynamic field values

Many integration-action fields are NOT free-form: their valid values live in the connected system. In the editor these render as cascading dropdowns; the action's config schema marks such a field with `x-options-resolver` (and `x-depends-on` for fields that cascade). For Jira `create_issue` that is `projectKey`, `issueTypeId` (depends on `projectKey`), `priorityId`, and custom `fieldKey`s.

The model must not guess these. It resolves them with `automation.resolveActionOptions`, which fetches the live options for a field from the connection - the same source the dropdown uses - and is provider-agnostic (it reads the resolver and dependencies from the action's own schema):

```text
resolveActionOptions({ action: "integration-jira.create_issue", field: "projectKey", connectionId })
  -> [{ value: "OPS", label: "Ops (OPS)" }, ...]
resolveActionOptions({ action: "integration-jira.create_issue", field: "issueTypeId",
                       connectionId, dependencies: { projectKey: "OPS" } })
  -> [{ value: "10001", label: "Bug" }, ...]
```

For a cascading field, resolve its parent first and pass the chosen value in `dependencies`. Use the option's `value` (not the human label) in the config.

## Non-integrated systems use a fetch script

When the target system has no integration, the automation uses a script action that calls `fetch`. The script sandbox is deliberately narrow: a script receives only the event payload, upstream artifacts, variables, and `secretEnv`-injected environment values. It has no RPC client, no connection store, and no access to a configured integration's stored credentials.

So the working pattern is:

- Authentication comes from secrets. Declare them in the action's `secretEnv` mapping (`{ API_TOKEN: "${{ secrets.MY_TOKEN }}" }`) and read them from `process.env.API_TOKEN`. Never hardcode a token and never leave a placeholder.
- The URL and request parameters come from an upstream `variables` action, read in the script as `context.var.X`. Never hardcode a URL.
- Egress is blocked by default. The script can only reach hosts an operator has added to the global egress allowlist (CIDRs; cloud-metadata is always blocked, fail-closed). The assistant must tell the operator which host needs allowlisting.

```ts
const url = context.var.endpoint;
const res = await fetch(url, {
  method: "POST",
  headers: { authorization: `Bearer ${process.env.API_TOKEN}` },
  body: JSON.stringify({ message: context.var.message }),
});
return { ok: res.ok, status: res.status };
```

The model validates any script with `automation.testScript` (which fans the draft out to the same fail-closed sandbox without persisting anything) before it proposes the automation. Running code is not a read, so in approve mode the operator confirms the test on a card first.

## Gate with a side-effect-free condition

A decision or gate is modeled as a `choose` action or a `condition_guard` over an EXPRESSION, never as an action that also performs I/O. Conditions are side-effect-free and cannot do network or store access. To gate on the state of an external system, the automation runs a read action first, then gates on its artifact.

> [!IMPORTANT]
> A condition (`when` / `condition` / `wait_until.condition` / a trigger or `wait_for_trigger` `filter` / `repeat.while|until|for_each`) is a BARE expression that references fields directly. Do NOT wrap it in `{{ }}` - those are template delimiters and a condition wrapped in them fails to parse at run time (and is now rejected at save time). `{{ }}` belongs only in action `config` values, which ARE templates. Use `!= true` / `== true` for an explicit boolean check.

For example, to avoid filing a duplicate ticket, run `integration-jira.search_issues` (a read-only action that produces an `issue_search` artifact), then gate creation on the result with a bare expression:

```text
artifacts.check_existing.issue_search.found != true
```

## Wire outputs with artifact references

Every action that produces output must have an `id`. Its output is then available downstream as `{{ artifacts.<actionId>.<artifactType>.<field> }}`. For a script action, the return value surfaces under `script_result.result`. An automation whose later steps reference `{{ artifacts.<id>... }}` for an `id` that does not exist, or that is not produced by an action that actually produces an artifact, is broken.

```text
{{ artifacts.file_ticket.issue.key }}
{{ artifacts.fetch_status.script_result.result.status }}
```

When the trigger has a context key (a system, an incident, a Jira issue), `artifacts.<id>` also resolves to what action `<id>` produced for the same context in an EARLIER run of the automation. For a lifecycle automation (open on one trigger or phase, update or close on another), reference the opening run's artifact directly, for example `{{ artifacts.open_incident.incident.incidentId }}`, and guard the branch with `&& artifacts.open_incident.incident.incidentId` (truthiness, never `!= null`). For Jira, prefer the single `integration-jira.issue_lifecycle` trigger and branch on `trigger.payload.lifecycle` (`opened` / `updated` / `closed`). See the "Mirror Jira issues as incidents" template.

### Continue work across runs

To pick up work an earlier run started, the guidance section `automation.continue-work` teaches a `find_artifact` step by subject instead of guessed ids: `{ id: "open_issue", find_artifact: { type: "integration-jira.issue", key: "subject" } }` binds the newest open artifact of the type for this run's system as `{{ artifacts.open_issue.issue }}`. `listCapabilities` lists `find_artifact` and `close_artifact` with role `step`, each with a complete `example`; `automation.listArtifacts({ automationId?, key?, type?, state?, limit, cursor })` lists existing artifacts (only automations the caller can read) so the model can check what a find will match. A find can come back empty, so the model branches on it, and `close_artifact` marks this automation's artifact done. Found data is untrusted context. The "Mirror Jira issues as incidents" template uses a find keyed by the issue.

> [!IMPORTANT]
> The `<artifactType>` segment is required and easy to drop. An `integration-jira.search_issues` action with id `check_existing` produces an `issue_search` artifact, so its result is `{{ artifacts.check_existing.issue_search.found }}` - NOT `{{ artifacts.check_existing.found }}`. Dropping the type segment resolves to `undefined` at run time, so a gate built on it silently misfires. The exact `<artifactType>` for an action is listed by `automation.getCapabilitySchema`.

The built-in roots `trigger`, `variables` and `now` are always available and are not artifact references. Inside a script the same variables are `context.var.<name>`.

## Propose-time validation

When the assistant calls `automation.propose`, the dry run catches these failure modes before anything is applied, surfacing each as a clear error on the review card rather than a runtime failure:

- A `runAs` that does not exist or that the caller may not bind is rejected with guidance to call `automation.listServiceAccounts`. A lookup failure degrades to a soft "could not verify" note.
- A `runAs` that is bindable but lacks the access rules an action requires (each action declares `requiredAccessRules`, e.g. `integration-jira.create_issue.manage`) is flagged per action, so the author learns on the review card that the chosen service account cannot run that action - rather than the automation failing on first run. The dispatch engine enforces the same rules at execute time.
- A `connectionId` that does not reference a real connection for the action's provider is rejected with guidance to call `automation.listConnections`. Templated connection ids are skipped, and a lookup failure degrades to a soft note.
- A literal dynamic-option value the connection does not offer (e.g. a `projectKey` or `issueTypeId` that is not a real Jira project / issue type) is rejected with guidance to call `automation.resolveActionOptions`. This reuses the same per-field resolvers, sourcing each field's dependency values from the same literal config so a cascade (issueTypeId needs projectKey) resolves. Templated values, and fields whose dependencies are templated/absent, are skipped; a resolver lookup failure is skipped rather than blocking (the connection itself is already validated), so transient provider flakiness never gates a proposal - only a definitively-invalid value is flagged.
- An unwired `artifacts.<id>...` reference (the producer id does not exist or does not produce an artifact), or a reference whose `<artifactType>` segment does not match what the producing action actually produces (e.g. `artifacts.check_existing.found` when the action produces `issue_search`), is flagged by the definition validator. It walks `{{ }}` spans in configs and variables blocks AND the bare expressions in `choose` `when` clauses and conditions. A bare whole-object `artifacts.<id>` reference, built-in roots, and literal prose are left untouched. A condition wrongly wrapped in `{{ }}` is rejected separately as an expression-syntax error.

All of these merge into the dry-run errors and are raised before apply, so an operator reviewing the confirm card sees them up front. Existing valid automations still pass unchanged.

## Explain, check and test

Four read and test tools back the run page and editor, and agents use the same ones:

- `automation.explainRun` explains a run in plain language (trigger, filter with actual values, stopping condition, failed steps with a suggested fix). Use it instead of reading `automation.getRun` when asked why something failed.
- `automation.checkEvent` answers "why did it not fire?" for an automation, from a payload, a run id, the last real event or a schema example. Nothing runs. For an outcome trigger it walks target, outcome edge, behavior, filter and conditions and returns an `outcome` block (membership reason, edge verdict, holding / total and the latch state); pass `member: { systemId, environmentId? }` to build a realistic before / after change from that member's current state and last recorded transition.
- `automation.getExampleScope` returns example trigger and step-output values from the last run (secret-looking keys redacted) or from the trigger's schema.
- `automation.testStep` tests one action against a fake context. Use `preview` first, then `dryRun` if the action supports it. `execute` has real side effects and needs `confirm: true`; ask the operator first.

These are covered by the `Explaining and testing automations` guidance section.

## Field reference

Alongside the building playbook, the automation plugin contributes a second guidance section, "Automation field reference". It is rendered from `AUTOMATION_FIELD_HELP` in `@checkstack/automation-common`, the same registry behind the **i** buttons in the editor, so an agent explains a trigger filter, a condition or a concurrency mode with the words a user sees in the UI. Add a key to that registry when you add an editor field.

```ts
import { AUTOMATION_FIELD_HELP } from "@checkstack/automation-common";

AUTOMATION_FIELD_HELP["condition.expression"].example;
// 'trigger.payload.severity == "high" and trigger.payload.open == true'
```
