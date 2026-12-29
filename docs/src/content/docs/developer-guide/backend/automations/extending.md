---
title: "Extending the automation platform"
description: "Register triggers, actions, artifact types, and pure filters into the automation engine from your plugin."
---

A plugin contributes to the automation platform by registering definitions into the extension points from `init`. `env.getExtensionPoint` is not available in `register`. This page is the reference for each registration. Registrations are buffered, so the load order of the plugins does not matter.

## The contract package

Everything a plugin contributes to automation lives in `@checkstack/automation-backend-api`: the extension points (`automationTriggerExtensionPoint`, `automationActionExtensionPoint`, `automationArtifactTypeExtensionPoint`, `automationFilterExtensionPoint`, `automationTemplateExtensionPoint`, `automationOutcomeExtensionPoint`, `automationTargetProviderExtensionPoint`, `entityExtensionPoint`), the `define*` helpers, the definition types and `automationHooks`. Depend on it instead of `@checkstack/automation-backend`, which is the plugin itself and exports only the test harness (`validateTemplateContributions`, `collectOutcomeSpecs`). `automation-backend` re-exports nothing from the contract package.

```ts
import {
  defineAction,
  defineTrigger,
  automationActionExtensionPoint,
} from "@checkstack/automation-backend-api";
```

### Labels, ids and versions

- Labels and descriptions of artifact types, triggers, actions, outcomes and filters are `Text` (a plain string or a message reference). The registry resolves them on the way out.
- `category` on a trigger or action is an open grouping key, not a label: use the same string for every entry of one group.
- Ids you contribute are persisted by stored automations, so they are qualified with your plugin id (`<pluginId>.<id>`). Filter names, trigger ids, action ids, artifact types and outcome ids all follow this. A rename keeps the old id in `aliases`.
- An artifact type's `schema` is a zod schema (version 1) or a `Versioned` schema. Artifact rows record the version they were written at, and an older row is migrated when an action consumes it. A trigger's `payloadSchema` takes the same two forms; dwell timers and runs record the payload version, and a dwell snapshot older than the current version is migrated before it fires. An entity's field-level history records `stateVersion` (default 1).

### Several artifacts and structured failures

An action declares its primary artifact type in `produces` and any further ones in `alsoProduces`. It returns the primary artifact in `artifact` and the rest in `artifacts`, built with `producedArtifact`, which checks the data against the type:

```ts
return {
  ok: true,
  artifact: { issueKey: issue.key },
  artifacts: [producedArtifact({ type: commentArtifactType, data: { commentId } })],
  externalId: issue.key,
  externalUrl: issue.url,
};
```

`error` is a string or `{ message, code?, retryable? }`; the run history records the code and the retry hint. A failure that may pass by itself also returns `retryAfterMs`: the run waits that long and executes the step again, up to three times. With `retryable: false`, more than an hour, or no attempt left, the step fails. Optional `effect` (`read` / `write` / `destructive`), `timeoutMs`, `idempotent` and `aliases` describe the action to the editor and to agents.

### Target dimensions

An outcome's targets select systems by a dimension. The catalog contributes the four built-ins (`systems`, `groups`, `environments`, `teams`) under their historical short ids. Any other plugin registers a dimension with `automationTargetProviderExtensionPoint.register({ id: "schedules", label, icon, ... })`; the platform sees the id qualified with your plugin id, and a target lists its ids under `extra` (`{ extra: { "oncall.schedules": ["sch-1"] } }`). An outcome names the dimensions it accepts in `targetDimensions`. An anchor that is about more than systems adds `subjects: [{ kind, id }]`.

## Registering a trigger

A trigger is hook-backed (subscribes to one of your plugin's hooks) or setup-backed (manages its own emission, e.g. a cron schedule). Declare a `contextKey` extractor so the engine can scope artifact lookups and `wait_for_trigger` matches. A trigger that needs per-automation configuration declares a versioned `config` - exactly like an action's `config` (see [Registering an action](#registering-an-action)).

Declare every trigger with `defineTrigger`. It infers the payload type from `payloadSchema` and the config type from `config`, types every callback (`contextKey`, `evaluateConfig`, `projectPayload`, `setup`'s `fire`) from them, and requires the `hook` to emit that same payload type. The registry only accepts what `defineTrigger` returns, so a plain object or a cast does not compile.

```ts
import {
  automationTriggerExtensionPoint,
  defineTrigger,
} from "@checkstack/automation-backend-api";
import { z } from "zod";

const triggers = env.getExtensionPoint(automationTriggerExtensionPoint);
triggers.register(
  defineTrigger({
    id: "incident_created",
    label: "Incident created",
    category: "Incidents",
    payloadSchema: z.object({ incidentId: z.string(), severity: z.string() }),
    hook: incidentHooks.created, // must emit { incidentId, severity }
    contextKey: ({ payload: p }) => p.incidentId, // p is typed from payloadSchema
  }),
);
```

Use one zod schema for both the hook payload and `payloadSchema` where you can (`defineHook({ id, payload: payloadSchema })`), so the two cannot drift. A setup-backed trigger's stored per-automation config is parsed with its `config` schema before `setup` sees it; an invalid stored config is logged and that automation's subscription is skipped.

`setup` runs on every instance for each enabled automation that uses the trigger, at boot and again when the automation changes. Its `fire` starts a run of that automation only. The teardown it returns gets a `reason`:

```ts
setup: async ({ config, identity, fire }) => {
  const watcher = watchFolder({ path: config.path, onChange: (file) => fire({ file }) });
  return async ({ reason }) => {
    await watcher.close(); // this process stops in both cases
    // Shared state only when no automation uses it anymore:
    if (reason === "removed") await forgetCursor({ id: identity.automationId });
  };
},
```

### Where the editor lists a trigger (`pickerGroup`)

The editor's trigger picker has two tabs: **Outcomes** (purpose-specific outcomes, worded as what happens) and **Events** (every other trigger). Outcome triggers are always on **Outcomes**. A plain trigger goes to **Events** unless it declares `pickerGroup: "outcomes"`: set that for a moment users care about in its own right, such as a problem opening or closing. It is listed on **Outcomes** under its `category`, as a trigger only (never a condition), and is hidden while a target is picked there, since a plain trigger takes no target. The value reaches the editor as `TriggerInfo.pickerGroup`; it has no runtime effect.

```ts
triggers.register(
  defineTrigger({
    id: "problem_opened",
    label: "Problem opened",
    category: "Problems",
    pickerGroup: "outcomes",
    payloadSchema: problemTriggerPayloadSchema,
    hook: problemHooks.opened,
    contextKey: ({ payload: p }) => p.problemId,
  }),
);
```

### Structured config gates (`evaluateConfig`)

A hook-backed trigger can carry an optional `evaluateConfig({ payload, config })` predicate. The fan-in calls it (with the incoming payload + the per-automation trigger `config`) before starting a run; a `false` result skips that firing. It runs before the operator's template `filter`. Use it for structured triggers whose firing depends on typed config rather than a hand-written expression. Every trigger callback (`contextKey`, `evaluateConfig`, `projectPayload`) takes ONE object argument and may return a promise, so a later release can pass more fields and a callback can look something up without a signature change. Keep it cheap: it runs for every firing of every automation that selected the trigger.

### Refuse a config that can never fire (`validateConfig`)

A config can be valid and still never match, for example a field name your payload does not have. Declare `validateConfig({ config })` on the trigger and return `{ path, message }` for each problem, with the path inside `config`. It runs when an automation is saved, validated or proposed by the assistant, and the save is refused with your text. Automations that were stored with the problem keep running and can still be edited.

### References are checked when an automation is saved

The save refuses a template that names something that never exists (an unknown root such as `{{ triger.payload.x }}`, an unknown trigger, step, artifact or variable) and warns about a payload field your `payloadSchema` does not declare. So declare every field your payload can carry, optional ones too; the warning quotes the declared names.

### Numeric thresholds over your own hook

The platform ships no hook-specific trigger. To offer a numeric threshold over your own hook, use `defineNumericStateTrigger`; the health-check plugin contributes `healthcheck.numeric_state` over `healthcheck.check.completed` exactly this way (its pre-1.0 id, `automation.numeric_state`, stays as an alias and stored automations were rewritten by a data migration).

```ts
import {
  defineNumericStateTrigger,
  numericStatePayloadFields,
} from "@checkstack/automation-backend-api";

export const latencyTrigger = defineNumericStateTrigger({
  id: "numeric_state",
  label: "Numeric threshold",
  category: "Latency",
  hook: checkCompletedHook,
  // The payload schema must include the two fields the trigger adds.
  payloadSchema: z.object({
    systemId: z.string(),
    latencyMs: z.number().optional(),
    ...numericStatePayloadFields,
  }),
  readField: ({ payload, field }) =>
    field === "latencyMs" ? (payload.latencyMs ?? null) : null, // null = no value
  contextKey: ({ payload }) => payload.systemId,
  // A sentence when the field name can never resolve; refuses the save.
  describeInvalidField: ({ field }) =>
    field === "latencyMs" ? undefined : `"${field}" is not a number this check reports.`,
  aliases: ["latency.threshold"], // former qualified ids
});
```

A trigger renamed or moved to another plugin lists its former qualified ids in `aliases`; the registry resolves them, and the owning plugin ships a data migration (or a definition upgrade for GitOps files) that rewrites stored references.

### Per-automation payload (`projectPayload`)

A hook-backed trigger can also declare `projectPayload({ payload, config })`. It runs after `evaluateConfig` passed, with the same payload and this automation's config, and its result becomes the run's `trigger.payload`. Use it when part of the payload depends on the automation's own config. For example, the Jira lifecycle trigger reports whether a change made the issue start or stop matching THIS automation's filter. Declare the added fields in `payloadSchema` so the editor offers them. Like `evaluateConfig` it may be async; a throw skips the firing.

```ts
triggers.register(
  defineTrigger({
    id: "issue_lifecycle",
    label: "Jira issue lifecycle",
    category: "Jira",
    payloadSchema: issueLifecyclePayloadSchema, // adds `lifecycle`
    config: new Versioned({ version: 1, schema: issueFilterConfigSchema }),
    hook: issueChangedHook,
    contextKey: ({ payload: p }) => p.contextKey,
    evaluateConfig: ({ payload: p, config }) => issueLifecyclePhase(p, config) !== undefined,
    projectPayload: ({ payload: p, config }) => ({ ...p, lifecycle: issueLifecyclePhase(p, config) }),
  }),
);
```

### Entity pickers in config

When an action or trigger config field holds the id of something a plugin owns (a system, an incident, a health check), declare it as a resource field. The automation editor renders the caller-scoped resource picker (`auth.pickResources`), which offers only what the signed-in user may read or manage, and never imports a domain plugin:

```ts
import { configString, Versioned, migrationChain } from "@checkstack/common";
import { catalogResourceTypes } from "@checkstack/catalog-common";

const configSchema = z.object({
  systemId: configString({
    "x-resource": { type: catalogResourceTypes.system, action: "read" },
  })
    .min(1)
    .describe("The system to change")
    .meta({ title: "System" }),
});
```

A list that is not a resource (users, for example) is a `defineOptionsResolver` ref from the owner's `*-common`, referenced as `"x-options-resolver": AUTH_USER_OPTIONS_RESOLVER.id` and contributed by the owner's frontend through `OptionsResolverSlot`. In the editor these fields offer **pick or template**, so a value from the run (`{{ trigger.payload.systemId }}`) still works.

The editor's own `state` condition picks its entity from the platform-owned list `AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER` (from `@checkstack/automation-common`), which the catalog contributes with its systems:

```ts
ext.metadata(OptionsResolverSlot, {
  id: "options.state-entities",
  metadata: defineOptionsResolverExtension({
    resolver: AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER,
    resolve: async ({ rpcApi, query, limit = 200 }) => {
      // `listSystems` filters by name and caps at `limit`: `truncated` makes the
      // picker search on the server as the user types.
      const { systems } = await rpcApi.forPlugin(CatalogApi).listSystems({ query, limit });
      return {
        items: systems.map((s) => ({ value: s.id, label: s.name, description: s.id })),
        ...(systems.length >= limit ? { truncated: true } : {}),
      };
    },
  }),
}),
```

See [Forms and fields](/checkstack/developer-guide/frontend/forms-and-fields/) for the whole field system.

### Friendly config labels (`title`)

Config forms label a field with its JSON-schema `title` when present, else with a humanized property key (`connectionId` becomes "Connection ID"). Set it with zod's `.meta({ title })` next to `.describe()`:

```ts
connectionId: configString({ "x-options-resolver": "connectionOptions" })
  .describe("The Jira connection to watch through")
  .meta({ title: "Jira connection" }),
```

### Connection-backed trigger config (`connectionProviderId`)

A trigger whose config picks a connection and cascading provider options (a project, a component) sets `connectionProviderId` to the fully-qualified integration provider id, exactly like an action does. The automation editor then resolves the config's `x-options-resolver` fields through that provider's connection store and option resolvers.

```ts
triggers.register(
  defineTrigger({
    id: "issue_created",
    label: "Jira issue created",
    category: "Jira",
    payloadSchema: issueChangedPayloadSchema,
    config: new Versioned({ version: 1, schema: issueFilterConfigSchema }),
    hook: issueChangedHook,
    contextKey: ({ payload: p }) => p.contextKey,
    connectionProviderId: "integration-jira.jira",
    evaluateConfig: isIssueCreated,
  }),
);
```

### What an event needs to be read

An event starts or resumes a run only when the automation's service account may read what it is about. Three declarations decide that, and all of them must be met:

- **Systems in the payload.** Every id marked with `entityRef("catalog.system")` must be readable (`catalog.system.read`, or a team role). Declare `reads` on the trigger to name something else.
- **The changed entity.** An event fired by an entity change needs what the entity's [`readRequires`](/checkstack/developer-guide/backend/automations/entity-state-machine/#who-may-read-an-entity) asks for.
- **`requiredAccessRules`.** Access rules the account must hold, for a payload that comes from a source with a rule of its own. A save that adds such a trigger to an account without the rule is refused.
- **`visiblePayload`.** Returns the payload as this account may see it, for a payload that carries more than `reads` asks for: a summary drops the objects the account may not read, a check result is left out for an account that may not manage the check. The run, its filter and its conditions only ever get the result.

Declare `reads` or `requiredAccessRules` on every trigger with a hook of its own: the default says nothing about another object in the payload, and asks for nothing when the payload names no system. `scripts/trigger-read-requires.test.ts` enforces it for the bundled plugins. A requirement with `globalRule: true` is only met by the global rule, not by a team role. When the platform cannot read the account's access at the moment, nothing is decided: the event is delivered again.

```ts
defineTrigger({
  id: "impact_propagated",
  // ...
  requiredAccessRules: [fooAccess.searchThings],
  reads: ({ payload }) => [
    { rule: catalogAccess.system.read, ids: payload.affected.map((s) => s.systemId) },
  ],
});
```

### Knowing what to watch (`automationTriggerConfigsRef`)

A trigger that polls an external system should only poll what enabled automations actually reference. The `automationTriggerConfigsRef` service lists the trigger declarations of enabled automations for a set of event ids. It reads the shared `automations` table on every call, so it reflects a create, edit or disable immediately and answers the same on every pod. `config` is the raw stored value; parse it with your own schema. A trigger with `requiredAccessRules` is listed only while the automation's service account holds them.

```ts
import { automationTriggerConfigsRef } from "@checkstack/automation-backend-api";

const reader = await env.getService(automationTriggerConfigsRef);
const configs = await reader.listEnabledTriggerConfigs({
  eventIds: ["integration-jira.issue_created", "integration-jira.issue_matched"],
});
// => [{ automationId, triggerId?, event, config }, ...]
```

The Jira issue-lifecycle triggers combine both: a cluster-wide recurring queue job derives its watch set from this reader, diffs the polled issues against a snapshot table, and emits one hook that five `evaluateConfig`-gated triggers share. See [`plugins/integration-jira-backend/src/lifecycle`](https://github.com/enyineer/checkstack/tree/main/plugins/integration-jira-backend/src/lifecycle).

## Registering an action

An action declares a versioned config schema and an `execute`. It may `produces` one artifact type and `consumes` several. `config` arrives already template-rendered; `consumedArtifacts` is the resolved upstream artifacts keyed by their local id.

Declare every action with `defineAction`. It infers the config type from `config` and the artifact type from `produces`, so `execute` and `dryRun` may only return an artifact of the produced type, and an action without `produces` may return none. The registry only accepts what `defineAction` returns, so a plain object or a cast does not compile.

> [!IMPORTANT]
> To call another plugin's procedures, an action MUST use the
> `rpcClient` handed to `execute` - it is bound to the automation's
> `runAs` service account, so every call is authorized exactly as that
> bounded identity (access rules + team scope). Never capture the trusted
> `coreServices.rpcClient` at registration time: that bypasses the
> automation's authorization and lets a run touch resources the service
> account cannot - a privilege-escalation path. See
> [Running as a service account](/checkstack/developer-guide/backend/automations/#running-as-a-service-account).

```ts
import {
  automationActionExtensionPoint,
  defineAction,
} from "@checkstack/automation-backend-api";

const actions = env.getExtensionPoint(automationActionExtensionPoint);
actions.register(
  defineAction({
    id: "create_issue",
    label: "Create Jira issue",
    category: "Jira",
    config: new Versioned({
      version: 1,
      schema: z.object({
        connectionId: z.string().max(200).describe("Jira connection"),
        summary: z.string().max(500).describe("Summary"),
      }),
    }),
    // A defineArtifactType definition (namespaced on registration). The
    // returned `artifact` must match its schema, or this does not compile.
    produces: issueArtifactType,
    execute: async ({ config, consumedArtifacts, logger, rpcClient }) => {
      // `rpcClient` is bound to the automation's `runAs` service account.
      const issue = await jira.create(config);
      return {
        ok: true,
        externalId: issue.key,
        artifact: { issueKey: issue.key, issueUrl: issue.url },
      };
    },
  }),
);
```

### Check what the service account may change

An action that writes through its own plugin's service passes no RPC middleware, so nothing checks the service account unless the action does. Ask `runAsAccess` for the same access the matching procedure asks a person for. Do it first in both `execute` and `dryRun`, before you look anything up, so a refused step does not tell what exists.

```ts
import {
  dryRunProblems,
  refusedBy,
  runAsProblems,
  type RunAsRequirement,
} from "@checkstack/automation-backend-api";

const requires = (systemId: string): RunAsRequirement[] => [
  { rule: catalogAccess.system.manage, ids: [systemId] },
];

dryRun: async ({ config, runAsAccess }) => {
  const denied = await runAsProblems({ runAsAccess, requires: requires(config.systemId) });
  if (denied.length > 0) return dryRunProblems({ problems: denied });
  // ...
},
execute: async ({ config, runAsAccess }) => {
  const refused = refusedBy({
    problems: await runAsProblems({ runAsAccess, requires: requires(config.systemId) }),
  });
  if (refused) return refused;
  // ...
},
```

A requirement is met by the global rule or by a team role on every id; a private object needs the team role. Set `parentType` for a record that is guarded by its parent (`{ by: "parent" }` in the contract), and `creates: true` when the step creates an object about that parent. A team's right to create objects of a type is not enough on its own: name the objects the new one is about. In tests, use `fakeRunAsAccess` from `@checkstack/automation-backend-api/testing`.

### Adding a dry run to an action

An action declares an optional `dryRun` so the editor's **Test this step** panel, the assistant and `automation.testStep` can show what the step would do without doing it. A dry run follows five rules:

1. **No writes and no outbound side effects.** Do not write to a store, send a notification, enqueue a job or emit a hook.
2. **No network.** Never call an external service, not even a read-only endpoint. Describe the request instead. Read-only calls to the platform itself (your own service, or `rpcClient` as the service account) are fine, and they also prove the service account may read the target.
3. **Validate against live state.** Check that the target (system, incident, issue key, connection) exists and is usable, and report every problem at once with `dryRunProblems`.
4. **Return the plan.** Use `dryRunPlan({ summary, payload })`. The payload is the exact request, input or `before`/`after` diff the real run would use, with secrets redacted (`redactHeaders`, `redactSecretsInText`).
5. **Share the plan with `execute`.** Extract one pure function that builds the request and call it from both `execute` and `dryRun`, so the preview can never drift from the real call.

```ts
import { dryRunPlan, dryRunProblems, redactHeaders } from "@checkstack/automation-backend-api";

// One builder, used by execute AND dryRun.
export function buildPostRequest({ config, token }: { config: PostConfig; token: string }) {
  return {
    method: "POST" as const,
    url: `${API_BASE}/messages`,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: { roomId: config.roomId, markdown: config.markdown },
  };
}

const action = defineAction({
  // ... id, label, config, produces: messageArtifactType
  dryRun: async ({ config, getService }) => {
    const store = await getService(connectionStoreRef);
    // `chatProvider` is the integration provider your plugin registered.
    const connection = await store.getConnectionForProvider({
      provider: chatProvider,
      connectionId: config.connectionId,
    });
    if (!connection) {
      return dryRunProblems({ problems: [`Connection not found: ${config.connectionId}`] });
    }
    const request = buildPostRequest({ config, token: "<token of the connection>" });
    return dryRunPlan({
      summary: `Would post a message to ${config.roomId}. Nothing was sent.`,
      payload: { ...request, headers: redactHeaders({ headers: request.headers }) },
    });
  },
  execute: async ({ config }) => {
    // ... builds the same request with buildPostRequest and sends it
    return { ok: true };
  },
});
```

A failed dry run returns `ok: false` with the joined problems as `error`; the panel also lists them under the summary. Test each action for the expected summary and payload, that the write or `fetch` mock is never called, that secrets are redacted, and that a missing target or connection is reported.

> [!NOTE]
> Actions that run user code (`integration-script.run_shell` and `run_script`) declare no `dryRun`: the editor hides the generic **Test this step** panel for them and offers a sandboxed script test instead. Notification acknowledge actions (the Acknowledge button on a chat message) are not automation actions and have no dry run.

### Evolving a config (migrate-then-validate)

Action and trigger configs are stored UNVERSIONED, nested raw in the
`automations.definition` blob. The platform reads them with
**assume-v1-on-read**: at runtime it calls `config.parseAssumingV1(...)`
(migrate, then validate leniently), and the editor validator calls
`config.parseStrictAssumingV1(...)` (migrate, then validate strictly so
genuine typos still surface). See
[Versioned data](/checkstack/developer-guide/backend/versioned-configs/).

To retire or reshape a field, bump the config's `version` and add a
migration - never silently drop it from the schema, or stored automations
that still carry the old key will error in the editor with
`Unrecognized key`. The script plugin's `run_script` / `run_shell` actions
retired their per-action `sandbox` key (the OS sandbox is global-only)
this way:

```ts
// v1 is the current shape plus the removed key; the chain must end in the
// current schema's input shape, which the compiler checks.
type RunScriptConfigV1 = z.input<typeof runScriptConfigSchema> & {
  sandbox?: unknown;
};

config: new Versioned({
  version: 2,
  schema: runScriptConfigSchema, // the current shape has no `sandbox`
  migrations: migrationChain<RunScriptConfigV1>({
    examples: [{ script: "echo hello", sandbox: "strict" }],
  }).step({
    fromVersion: 1,
    toVersion: 2,
    description: "Drop the removed per-action `sandbox` override key",
    migrate: ({ sandbox: _sandbox, ...rest }) => rest,
  }),
}),
```

A `version > 1` config MUST ship a complete migration chain back to v1; a
registry-driven contract test enumerates every registered config and fails
CI if one is missing.

### Consuming an artifact

Declare `consumes: [issueArtifactType]` and read the upstream artifact with `readConsumedArtifact({ consumedArtifacts, type: issueArtifactType })`. It is typed from the artifact type's schema and validates the stored value against it, returning `undefined` when there is none or it does not match. The engine hands over the newest artifact of that type for the run's context key, from this run or an earlier one; a run without a context key gets only artifacts produced earlier in the SAME run (see [consumed artifacts](/checkstack/developer-guide/backend/automations/primitives/#consumed-artifacts-consumes)). The convention is config-takes-priority-else-artifact, so an operator can pin a value explicitly or let it flow from upstream:

```ts
consumes: [issueArtifactType],
execute: async ({ config, consumedArtifacts }) => {
  const upstream = readConsumedArtifact({ consumedArtifacts, type: issueArtifactType });
  const issueKey = config.issueKey ?? upstream?.issueKey;
  // …
},
```

## Registering an artifact type

An artifact type gives `produces` / `consumes` a typed schema. Mint it with `defineArtifactType`, register it from your plugin's `init` and pass the SAME object to the action's `produces` / `consumes`: the id is a branded `ArtifactTypeId`, so a hand-typed string does not compile and a rename cannot leave the two out of step.

```ts
import {
  automationArtifactTypeExtensionPoint,
  defineArtifactType,
} from "@checkstack/automation-backend-api";

export const issueArtifactType = defineArtifactType({
  id: "issue", // persisted: stored artifacts reference `{pluginId}.issue`
  label: "Jira issue",
  schema: z.object({ issueKey: z.string(), issueUrl: z.string().url() }),
});

// in init: the extension point qualifies the id with your plugin id
const artifactTypes = env.getExtensionPoint(automationArtifactTypeExtensionPoint);
artifactTypes.register(issueArtifactType);
```

The local id is namespaced to `{pluginId}.{id}` (e.g. `integration-jira.issue`).

### Marking system references (`entityRef`)

Mark every field of a trigger payload or artifact schema that holds a system, group or environment id with `entityRef(kind)` (or `entityRefArray(kind)` for a list). The marker is zod metadata (`x-entity`) that survives `.describe()`, `.optional()` and `.min()` and appears in the JSON Schema, so the platform reads it without knowing your plugin:

```ts
import { entityRef, entityRefArray } from "@checkstack/automation-common";

const payloadSchema = z.object({
  systemId: entityRef("catalog.system").describe("The system that changed."),
  environmentId: entityRef("catalog.environment").optional(),
});

const incidentArtifactType = defineArtifactType({
  id: "incident",
  label: "Incident",
  schema: z.object({ incidentId: z.string(), systemIds: entityRefArray("catalog.system") }),
});
```

What the markers drive:

- **`providesSubject`.** A trigger provides a run subject ("this run's system") when its payload schema has a `catalog.system` ref: one single ref is `one`, an array or several refs is `many`, none is `none`. It is derived at registration, never a hand list, and shown on `TriggerInfo.providesSubject`. Outcome triggers always provide one (the anchor); an outcome whose instance may cover several systems sets `subjectCardinality: "many"`. An outcome whose instance is not a system also sets `noun` (`Text`, singular, lowercase, e.g. `"incident"`): the editor words "Fires for every incident that changes" from it, and falls back to "system". The editor never derives the noun from the entity kind. A trigger definition may override the derivation with `providesSubject`.
- **The run subject.** When a run starts, the engine reads the systems (and an environment) from the payload refs and stores them on the run (`automation_runs.subject`), in scope as `subject.systems` / `subject.system`.
- **`set_subject` and `setRunSubjectFromArtifact`.** A `set_subject: { from: "{{ artifacts.<id>.<name> }}" }` step reads the artifact's `catalog.system` refs through its type's schema. Engine code can call `setRunSubjectFromArtifact({ ctx, artifactType, data, mode })` for the same effect.
- `extractEntityRefs({ schema, data, kind })` returns the marked values of any value against its schema.

A plain `z.string()` named `systemId` is not a reference; only the marker counts.

### Closing artifacts with the entity (`closesWhen`)

When an artifact stands for one entity of your plugin (an incident, a maintenance window), declare `closesWhen` so the artifact closes when that entity reaches a final state. Pass the entity type you defined with `defineEntityType`, the artifact field that holds the entity id, a short description, and `isClosed` over the entity's state (`null` means the entity is gone):

```ts
import { defineArtifactType } from "@checkstack/automation-backend-api";
import { incidentEntity } from "./incident-entity";

export const incidentArtifactType = defineArtifactType({
  id: "incident",
  label: "Incident",
  schema: z.object({ incidentId: z.string(), status: z.string() }),
  closesWhen: {
    entity: incidentEntity,
    idField: "incidentId", // typed: must be a string field of the schema
    description: "when the incident is resolved or deleted",
    isClosed: (state) => state === null || state.status === "resolved",
  },
});
```

Everything is typed from the two definitions: `idField` must name a string field of the artifact schema, and `state` is the entity's own state type, so comparing against a status the entity cannot have does not compile. At runtime the platform parses the state with the entity's schema; a state it rejects never closes the artifact.

What the platform does with it:

- Records `lifecycle_entity = <kind>:<id>` with each artifact of the type.
- Subscribes once per entity kind to entity changes in work-queue mode (one pod per change) and closes every open artifact tracking the changed entity whose new state `isClosed` accepts, in one set-based `UPDATE`.
- When an artifact is recorded for an entity that already finished, closes it at once.
- At boot, backfills the marker for older rows and closes open artifacts whose entity finished while no pod was listening.
- Run retention keeps a run while it holds an open artifact of such a type.

`listArtifactTypes` exposes the rule as `closesWhen: { entityKind, description }`. Types without an entity (a Jira issue, which has no entity in Checkstack, or a sent notification) stay open until a `close_artifact` step closes them.

### Keying an artifact (`artifactKey`)

The engine keys every artifact by what it is about (the run's single system, else its context key; see [primitives](/checkstack/developer-guide/backend/automations/primitives/#artifact-identity-key)). An action whose artifact is about something else returns `artifactKey` with its result, and `find_artifact` matches that key:

```ts
execute: async (ctx) => {
  const issue = await createIssue(ctx.config);
  return { ok: true, artifact: issue, artifactKey: issue.issueKey };
},
```

### Validation of produced artifacts

The engine validates every artifact an action returns against its declared type's schema BEFORE it records it or exposes it as `artifacts.<id>.<name>`:

- The schema MUST be a zod object (`z.object(...)`). Registering a type whose schema is not an object (`z.unknown()`, a scalar) throws at boot, because validation against it would accept anything.
- An artifact the schema rejects fails the step with an error that names the action, the type and every zod issue, for example `Action "maintenance.clear_system" produced a "maintenance.window" artifact that its type rejects: maintenanceId: Invalid input`. Nothing is recorded. This is a bug in the action: fix the action or the schema, never loosen the check.
- An action whose `produces` type was never registered fails the step too.
- Validation is a check, not a transform: the stored data is exactly what the action returned.

One action that can produce differently shaped results declares a separate type per shape (for example `maintenance.window` for one window, `maintenance.cleared_windows` for the windows a clear step closed). `scripts/automation-artifact-types.test.ts` loads every plugin and fails when a type is not a zod object or an action produces an unregistered type.

The editor's **Test this step** panel (`automation.testStep`, mode `execute`) runs the same check on the artifact a real test run returns. It records nothing, but reports a rejected artifact as `artifactError` (and `error`) with the same message a real run fails the step with.

### Changing a stored definition shape

This applies to plugins in the Checkstack repository. In your own plugin, keep old ids in `aliases` and evolve configs with `Versioned` migrations, so stored automations keep loading.

When a change makes stored automation definitions outdated (a removed trigger, a renamed artifact name such as `artifacts.<id>.window` to `.cleared_windows`), add a `DefinitionUpgrade` to `DEFINITION_UPGRADES` in `core/automation-backend/src/migration/definition-upgrades.ts`. Do not write a separate boot migration. The registry is applied on two paths:

- On boot, `runDefinitionUpgradeMigration` rewrites every stored automation.
- On GitOps import, the `Automation` kind's reconcile applies the same upgrades to the spec before it is stored, so a stale repository file cannot put the old shape back. The sync records a warning on the entity that names the automation and the change to make in the repository (`repositoryHint`).

An upgrade is a pure, idempotent function and carries an `example` (`before` / `after`):

```ts
export const myUpgrade: DefinitionUpgrade = {
  id: "my-upgrade",
  upgrade: (definition) => ({ definition: rewrite(definition), changes: countOfRewrites }),
  repositoryHint: "Change artifacts.<step id>.old to artifacts.<step id>.new.",
  example: { before: { /* old shape */ }, after: { /* new shape */ } },
};
```

`definition-upgrades.test.ts` runs every registered example through both paths, and fails when a file under `migration/` updates the automations table on its own.

## Registering a pure filter

Plugins can contribute template filters through `automationFilterExtensionPoint`. Filters MUST be pure and synchronous - the engine evaluates them inline during rendering, with no async or I/O.

```ts
import { automationFilterExtensionPoint } from "@checkstack/automation-backend-api";

const filters = env.getExtensionPoint(automationFilterExtensionPoint);
filters.register({
  id: "percent", // qualified on registration: my-plugin.percent
  label: "Percent",
  description: "Format a 0-1 ratio as a percentage string.",
  args: [{ name: "decimals", optional: true }],
  filter: ({ value, args: [decimals] }) => {
    const n = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(n)) return value;
    return `${(n * 100).toFixed(typeof decimals === "number" ? decimals : 0)}%`;
  },
});
```

A filter id is qualified with the registering plugin's id and templates write the qualified name (`{{ ratio | my-plugin.percent(1) }}`), so two plugins can never collide and stored automations always mean the same filter. A filter that reuses a built-in name, or a second registration of the same qualified id, throws at boot naming both plugins. A renamed filter keeps its old local id in `aliases`.

## Exposing reactive state

Domain state (an incident's status, a maintenance window, a system's health) is made reactive through the separate `automation.entity` extension point, not as a hand-rolled change hook. `defineEntity` is a reactive wrapper: the plugin keeps owning its state and passes a `read` accessor, and every write goes through `handle.mutate`. Resolve `entityExtensionPoint` and call `defineEntity` to get a typed, reactive entity; declare `triggers` on the entity to map a change to the trigger event id(s) it fires, and use `onEntityChanged` to react to another plugin's changes.

```ts
import { entityKind } from "@checkstack/common";
import {
  defineEntityType,
  entityExtensionPoint,
} from "@checkstack/automation-backend-api";

// Kind + state schema, declared once; triggers and outcomes bind to it too.
export const incidentEntity = defineEntityType({
  kind: entityKind("incident"),
  state: IncidentEntityStateSchema,
  readRequires: ({ id }) => [{ rule: incidentAccess.incident.read, ids: [id] }],
});

const entity = env.getExtensionPoint(entityExtensionPoint);
const handle = entity.defineEntity({
  ...incidentEntity,
  read: (ids) => incidentService.getManyEntityStates(ids),
});
```

See [the entity state machine](/checkstack/developer-guide/backend/automations/entity-state-machine/) for the full API, the non-reactive escape hatch, delivery semantics, and runnable examples.

## Contributing outcomes and target providers

An outcome is a purpose-specific trigger over a target of systems, such as "System goes down" for every system in a group. A state outcome also offers a matching condition ("System is down"). Two extension points carry the pieces: a domain plugin registers outcomes, and the plugin that owns systems, groups, environments and teams registers one target provider per dimension. automation-backend imports neither.

> [!IMPORTANT]
> In `afterPluginsReady` every outcome is compiled into an entity-driven trigger (its qualified id, `config` = the outcome's params, `TriggerInfo.outcome` set) plus a change deriver for its entity kind, and the dispatch gate evaluates target, edge and behavior (see [reactive dispatch](/checkstack/developer-guide/backend/automations/reactive-dispatch/#outcome-triggers)). Save-time rules: a `target` is required on an outcome trigger and rejected on any other trigger, `behavior` is rejected on a plain trigger, `first` / `all` need a state outcome with `instancesFor`, and only the dimensions the outcome declares are accepted. For the condition an outcome offers, see [outcome conditions](/checkstack/developer-guide/backend/automations/sensing-layer/#outcome).

### Registering an outcome

Declare an outcome with `defineOutcome` and register it on `automationOutcomeExtensionPoint`. A state outcome (`shape: "state"`) has `holds`; an event outcome (`shape: "event"`) has `matches` and is trigger only, behavior `each` only. The outcome names its entity type (`entity: healthEntity`, from `defineEntityType`), so `state` in `holds` / `anchor` / `heldSince` and `changed.prev` / `next` in `matches` are typed from the entity's state schema, and `params` from the params schema; reading a field the state does not have is a compile error. At runtime the state is parsed with the same schema before any callback runs. The id is qualified with the registering plugin's id and is persisted, so a rename keeps the old id as an alias. A plugin may contribute outcomes over an entity kind it does not own; an outcome whose entity kind no plugin defined is dropped with an error log in `afterPluginsReady`.

```ts
import { z } from "zod";
import { entityKind, Versioned } from "@checkstack/common";
import {
  automationOutcomeExtensionPoint,
  defineEntityType,
  defineOutcome,
} from "@checkstack/automation-backend-api";

const healthEntity = defineEntityType({
  kind: entityKind("health"),
  state: z.object({
    status: z.enum(["healthy", "degraded", "unhealthy"]),
    systemId: z.string(),
    environmentId: z.string().optional(),
  }),
});

env.getExtensionPoint(automationOutcomeExtensionPoint).register(defineOutcome({
  entity: healthEntity, // types `state` below
  id: "system_becomes_unhealthy", // persisted as healthcheck.system_becomes_unhealthy
  shape: "state",
  domain: "health",
  label: "System goes down",
  conditionLabel: "System is down",
  targetDimensions: ["systems", "groups", "environments", "teams"],
  params: new Versioned({
    version: 1,
    schema: z.object({
      includeDegraded: z.boolean().default(false).describe("Also count degraded as unhealthy."),
    }),
  }),
  holds: ({ state, params }) =>
    state.status === "unhealthy" || (params.includeDegraded && state.status === "degraded"),
  anchor: ({ state }) => ({ systemIds: [state.systemId], environmentId: state.environmentId }),
  instancesFor: ({ systemIds, environmentIds }) => health.instanceIds({ systemIds, environmentIds }),
  // The entity id of a system; a kind with ids of its own looks up the newest one.
  latestInstanceFor: async ({ systemId, environmentId }) =>
    environmentId ? `${systemId}:${environmentId}` : systemId,
}));
```

| Field | Purpose |
| --- | --- |
| `keywords` | Optional synonyms users search for ("outage", "breach"). Shown to the assistant as "Also called: ..." and matched by the picker, so the `description` stays one plain sentence; `scripts/outcome-description-synonyms.test.ts` rejects synonym lists in descriptions. |
| `targetDimensions` | The dimensions a target for this outcome may use. Any other dimension is a validation issue. |
| `params` | Versioned zod schema of the outcome's parameters; it must pass the config bounds audit. |
| `anchor` | Where an entity instance sits in the target space: its systems and, for per-environment instances, its environment. |
| `instancesFor` | The entity ids inside a resolved target. Needed for `first` / `all` behavior and outcome conditions; also gives `previewTarget` its `instanceCount`. |
| `latestInstanceFor` | Required. The entity id "Check an event" uses when somebody picks one system: the current instance of that system, else its last one, `undefined` when it never had one. Never return the system id unless your entity is keyed by it, or every check says that there is nothing to check. |
| `noun` | What one instance is called when it is not a system: `"incident"`, `"maintenance window"`. |
| `heldSince` | State outcomes only: since when an instance has held. Without it a condition `for:` is a validation error. |

### Registering a target provider

`automationTargetProviderExtensionPoint` takes one `AutomationTargetProvider` per dimension (`systems`, `groups`, `environments`, `teams`). A second provider for the same dimension throws at registration. Every visibility-sensitive method receives a `TargetReader`, an RPC client bound to the principal whose access applies: the signed-in user for search, preview and save-time checks, the automation's `runAs` service account at run time.

```ts
import { automationTargetProviderExtensionPoint } from "@checkstack/automation-backend-api";

env.getExtensionPoint(automationTargetProviderExtensionPoint).register({
  id: "groups",
  label: "Groups",
  search: ({ query, limit, reader }) => searchGroups({ query, limit, client: reader.rpcClient }),
  describe: ({ ids, reader }) => groupNames({ ids, client: reader.rpcClient }),
  resolveSystems: async ({ ids }) => {
    const members = await groupMembers({ ids }); // ignores visibility
    return { systemIds: members.systemIds, unknownIds: members.missingGroupIds };
  },
  containsSystem: ({ ids, systemId }) => isMemberOfAny({ ids, systemId }),
  assertReadable: ({ ids, reader }) => unreadableGroups({ ids, client: reader.rpcClient }),
  filterReadable: ({ ids, reader }) => readableGroups({ ids, client: reader.rpcClient }),
});
```

`resolveSystems` ignores visibility; the resolver applies it afterwards through the `systems` provider's `filterReadable`, and without a `systems` provider every match counts as hidden.

#### Reporting membership changes

`first` / `all` outcome triggers count the instances inside a target, so they must re-evaluate when the systems a target selects change, not only when a member's state changes. After a write that changes which systems an id selects (a system joins or leaves a group, an environment link is added or removed, a team's grants change, a system is created or deleted), call `membershipChanged` on the same extension point:

```ts
const targets = env.getExtensionPoint(automationTargetProviderExtensionPoint);

// after the write committed
await targets.membershipChanged({ dimension: "groups", ids: [groupId] });
```

The payload is `TargetMembershipChangedSchema` from `@checkstack/automation-common` (`dimension`, 1 to 500 `ids`, optional `occurredAt`). The call is validated, buffered until automation is ready, and travels on an internal work-queue hook, so exactly one pod re-evaluates. That pod re-settles every enabled `first` / `all` outcome trigger: it fires one whose aggregate became met and re-arms one whose aggregate is no longer met. `each` triggers ignore membership changes.

#### The catalog's providers

catalog-backend provides all four dimensions ([`automation-targets.ts`](https://github.com/enyineer/checkstack/blob/main/core/catalog-backend/src/automation-targets.ts)), registered in its `init`:

| Dimension | Selects | Readable when |
| --- | --- | --- |
| `systems` | The listed systems that exist. | The reader's read scope (`catalog.listSystems`) contains the system. |
| `groups` | The group members (`systems_groups`). | The reader sees the group. At save time a group with any member hidden from the author is reported as unreadable. |
| `environments` | The systems linked to the environment (`systems_environments`). A system linked to no environment is not selected. | The reader holds the environment read rule. |
| `teams` | The systems the team holds an `owner` or `editor` grant on, directly or through a grant on a group. `viewer` grants do not count. | The reader can see the team (`auth.getTeams`). |

Structure reads are one indexed query per call; teams read auth's relation tuples through the trusted service client (`listObjectsForTeams`). Visibility always goes through the reader's RPC client, so the same rules and team grants apply as in the UI. `assertReadable` reports only ids that exist; unknown ids are reported once, by the resolver. Every write that changes a group's members or an environment's links (including deletes and GitOps reconciles) goes through the catalog's `EntityService`, which reports a target membership change so `first` / `all` triggers re-evaluate.

### How a target resolves

`resolveTarget({ target, providers, allowedDimensions?, reader? })` (`core/automation-backend/src/outcomes/target-resolver.ts`, internal to the engine) is the single implementation of the target semantics, used by `previewTarget` and by the dispatch gate (`first` / `all` aggregates). `matchTargetMembership` answers the same question for one system through `containsSystem`.

- `systems`, `groups` and `teams` form a union.
- `environments` is a scope: alone it selects the systems linked to the environments, together with another dimension it intersects.
- `exclude.systems`, `exclude.groups` and `exclude.teams` remove systems; `exclude.environments` only drops those environment slices from instance matching.
- A dimension the outcome does not declare, or one without a provider, is an issue with a path and contributes nothing. A target with issues never fires.
- Nothing is cached between calls, so every pod resolves the same target to the same systems.

```yaml
triggers:
  - event: healthcheck.system_becomes_unhealthy
    target:
      groups: [grp_payments]
      environments: [env_prod]
      exclude: { systems: [sys_legacy_batch] }
    behavior: each
```
