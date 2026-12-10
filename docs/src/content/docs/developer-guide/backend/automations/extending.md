---
title: "Extending the automation platform"
description: "Register triggers, actions, artifact types, and pure filters into the automation engine from your plugin."
---

A plugin contributes to the automation platform by registering definitions into the extension points during its `register()` phase. This page is the reference for each registration. Triggers and artifact types are usually registered in `register()`; actions that capture a service instance register in `init()` (where the service exists) via the same buffered extension point.

## Registering a trigger

A trigger is hook-backed (subscribes to one of your plugin's hooks) or setup-backed (manages its own emission, e.g. a cron schedule). Declare a `contextKey` extractor so the engine can scope artifact lookups and `wait_for_trigger` matches. A trigger that needs per-automation configuration declares a versioned `config` - exactly like an action's `config` (see [Registering an action](#registering-an-action)).

```ts
import { automationTriggerExtensionPoint } from "@checkstack/automation-backend";
import { Versioned } from "@checkstack/backend-api";
import { z } from "zod";

const triggers = env.getExtensionPoint(automationTriggerExtensionPoint);
triggers.register(
  {
    id: "incident_created",
    label: "Incident created",
    category: "Incidents",
    payloadSchema: z.object({ incidentId: z.string(), severity: z.string() }),
    hook: incidentHooks.incidentCreated, // hook-backed
    contextKey: (p) => p.incidentId,
  },
  pluginMetadata,
);
```

### Structured config gates (`evaluateConfig`)

A hook-backed trigger can carry an optional `evaluateConfig(payload, config)` predicate. The fan-in calls it (with the incoming payload + the per-automation trigger `config`) before starting a run; a `false` result skips that firing. It runs before the operator's template `filter`. Use it for structured triggers whose firing depends on typed config rather than a hand-written expression - the built-in `numeric_state` trigger uses it for its `above` / `below` threshold. The predicate MUST be pure and synchronous.

```ts
triggers.register(
  {
    id: "numeric_state",
    label: "Numeric threshold",
    payloadSchema: numericStatePayloadSchema,
    config: new Versioned({
      version: 1,
      schema: z.object({ field: z.string(), above: z.number().optional() }),
    }),
    hook: someCheckCompletedHook,
    contextKey: (p) => p.systemId,
    evaluateConfig: (payload, config) =>
      extractField(payload, config.field) > (config.above ?? Infinity),
  },
  pluginMetadata,
);
```

### Per-automation payload (`projectPayload`)

A hook-backed trigger can also declare `projectPayload(payload, config)`. It runs after `evaluateConfig` passed, with the same payload and this automation's config, and its result becomes the run's `trigger.payload`. Use it when part of the payload depends on the automation's own config. For example, the Jira lifecycle trigger reports whether a change made the issue start or stop matching THIS automation's filter. Declare the added fields in `payloadSchema` so the editor offers them. Like `evaluateConfig` it must be pure and synchronous; a throw skips the firing.

```ts
triggers.register(
  {
    id: "issue_lifecycle",
    label: "Jira issue lifecycle",
    payloadSchema: issueLifecyclePayloadSchema, // adds `lifecycle`
    config: new Versioned({ version: 1, schema: issueFilterConfigSchema }),
    hook: issueChangedHook,
    contextKey: (p) => p.contextKey,
    evaluateConfig: (p, config) => issueLifecyclePhase(p, config) !== undefined,
    projectPayload: (p, config) => ({ ...p, lifecycle: issueLifecyclePhase(p, config) }),
  },
  pluginMetadata,
);
```

### Entity pickers in config (`AutomationOptionsResolverSlot`)

When an action or trigger config field holds the id of something a plugin owns (a system, an incident, a user), give it `"x-options-resolver": "<owner>.<things>"` and let the OWNING plugin's frontend contribute the resolver through `AutomationOptionsResolverSlot` (from `@checkstack/automation-common`). The automation editor never imports a domain plugin; it merges every contribution by name. The resolver calls the owning plugin's own list endpoint as the signed-in user, so the picker only offers what that user may read.

```ts
// catalog-frontend/src/index.tsx
ext.metadata(AutomationOptionsResolverSlot, {
  id: "automation-options-resolvers", // becomes "catalog.automation-options-resolvers"
  metadata: {
    buildResolvers: ({ rpcApi }) => ({
      [CATALOG_SYSTEM_OPTIONS_RESOLVER]: async () => {
        const { systems } = await rpcApi.forPlugin(CatalogApi).listSystems({});
        return systems.map((s) => ({ value: s.id, label: s.name }));
      },
    }),
  },
}),
```

Export the resolver name from the owner's `*-common` package so backend schemas in any plugin can reference it. In the editor, these fields offer **pick or template**, so a value from the run (`{{ trigger.payload.systemId }}`) still works.

The editor's own `state` condition picks its entity through the same slot, under the platform-owned name `AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER` (from `@checkstack/automation-common`). The catalog contributes it with its systems. With no contribution the picker falls back to manual id entry.

```ts
buildResolvers: ({ rpcApi }) => ({
  [AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER]: async () => {
    const { systems } = await rpcApi.forPlugin(CatalogApi).listSystems({});
    return systems.map((s) => ({ value: s.id, label: s.name, description: s.id }));
  },
}),
```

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
  {
    id: "issue_created",
    label: "Jira issue created",
    payloadSchema: issueChangedPayloadSchema,
    config: new Versioned({ version: 1, schema: issueFilterConfigSchema }),
    hook: issueChangedHook,
    contextKey: (p) => p.contextKey,
    connectionProviderId: "integration-jira.jira",
    evaluateConfig: isIssueCreated,
  },
  pluginMetadata,
);
```

### Knowing what to watch (`automationTriggerConfigsRef`)

A trigger that polls an external system should only poll what enabled automations actually reference. The `automationTriggerConfigsRef` service lists the trigger declarations of enabled automations for a set of event ids. It reads the shared `automations` table on every call, so it reflects a create, edit or disable immediately and answers the same on every pod. `config` is the raw stored value; parse it with your own schema.

```ts
import { automationTriggerConfigsRef } from "@checkstack/automation-backend";

const reader = await env.getService(automationTriggerConfigsRef);
const configs = await reader.listEnabledTriggerConfigs({
  eventIds: ["integration-jira.issue_created", "integration-jira.issue_matched"],
});
// => [{ automationId, triggerId?, event, config }, ...]
```

The Jira issue-lifecycle triggers combine both: a cluster-wide recurring queue job derives its watch set from this reader, diffs the polled issues against a snapshot table, and emits one hook that five `evaluateConfig`-gated triggers share. See [`plugins/integration-jira-backend/src/lifecycle`](https://github.com/enyineer/checkstack/tree/main/plugins/integration-jira-backend/src/lifecycle).

## Registering an action

An action declares a versioned config schema and an `execute`. It may `produces` one artifact type and `consumes` several. `config` arrives already template-rendered; `consumedArtifacts` is the resolved upstream artifacts keyed by their local id.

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
import { automationActionExtensionPoint } from "@checkstack/automation-backend";
import { Versioned } from "@checkstack/backend-api";

const actions = env.getExtensionPoint(automationActionExtensionPoint);
actions.register(
  {
    id: "create_issue",
    label: "Create Jira issue",
    category: "Jira",
    config: new Versioned({
      version: 1,
      schema: z.object({ connectionId: z.string(), summary: z.string() }),
    }),
    produces: issueArtifactType, // a defineArtifactType definition (namespaced on registration)
    execute: async ({ config, consumedArtifacts, logger, rpcClient }) => {
      // `rpcClient` is bound to the automation's `runAs` service account.
      const issue = await jira.create(config);
      return {
        success: true,
        externalId: issue.key,
        artifact: { issueKey: issue.key, issueUrl: issue.url },
      };
    },
  },
  pluginMetadata,
);
```

### Adding a dry run to an action

An action declares an optional `dryRun` so the editor's **Test this step** panel, the assistant and `automation.testStep` can show what the step would do without doing it. A dry run follows five rules:

1. **No writes and no outbound side effects.** Do not write to a store, send a notification, enqueue a job or emit a hook.
2. **No network.** Never call an external service, not even a read-only endpoint. Describe the request instead. Read-only calls to the platform itself (your own service, or `rpcClient` as the service account) are fine, and they also prove the service account may read the target.
3. **Validate against live state.** Check that the target (system, incident, issue key, connection) exists and is usable, and report every problem at once with `dryRunProblems`.
4. **Return the plan.** Use `dryRunPlan({ summary, payload })`. The payload is the exact request, input or `before`/`after` diff the real run would use, with secrets redacted (`redactHeaders`, `redactSecretsInText`).
5. **Share the plan with `execute`.** Extract one pure `plan` / `buildRequest` function and call it from both `execute` and `dryRun`, so the preview can never drift from the real call.

```ts
import { dryRunPlan, dryRunProblems, redactHeaders } from "@checkstack/automation-backend";

// One builder, used by execute AND dryRun.
export function buildPostRequest({ config, token }: { config: PostConfig; token: string }) {
  return {
    method: "POST" as const,
    url: `${API_BASE}/messages`,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: { roomId: config.roomId, markdown: config.markdown },
  };
}

const action: ActionDefinition<PostConfig, MessageArtifact> = {
  // ...
  dryRun: async ({ config, getService }) => {
    const connection = await (await getService(connectionStoreRef)).getConnection(config.connectionId);
    if (!connection) {
      return dryRunProblems({ problems: [`Connection not found: ${config.connectionId}`] });
    }
    const request = buildPostRequest({ config, token: "<token of the connection>" });
    return dryRunPlan({
      summary: `Would post a message to ${config.roomId}. Nothing was sent.`,
      payload: { ...request, headers: redactHeaders({ headers: request.headers }) },
    });
  },
  execute: async ({ config /* ... */ }) => { /* uses buildPostRequest too */ },
};
```

A failed dry run returns `success: false` with the joined problems as `error`; the panel also lists them under the summary. Test each action for the expected summary and payload, that the write or `fetch` mock is never called, that secrets are redacted, and that a missing target or connection is reported.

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
retired their per-action `sandbox` key (the OS sandbox is now global-only)
this way:

```ts
import { Versioned, type Migration } from "@checkstack/backend-api";

const dropSandboxMigration: Migration<Record<string, unknown>, unknown> = {
  fromVersion: 1,
  toVersion: 2,
  description: "Drop the removed per-action `sandbox` override key",
  migrate: ({ sandbox: _sandbox, ...rest }) => rest,
};

config: new Versioned({
  version: 2,
  schema: runScriptConfigSchema, // no longer mentions `sandbox`
  migrations: [dropSandboxMigration],
}),
```

A `version > 1` config MUST ship a complete migration chain back to v1; a
registry-driven contract test enumerates every registered config and fails
CI if one is missing.

### Consuming an artifact

Declare `consumes: [issueArtifactType]` and read `consumedArtifacts["issue"]`. The convention is config-takes-priority-else-artifact, so an operator can pin a value explicitly or let it flow from upstream:

```ts
consumes: [issueArtifactType],
execute: async ({ config, consumedArtifacts }) => {
  const upstream = consumedArtifacts["issue"] as { issueKey?: string } | undefined;
  const issueKey = config.issueKey ?? upstream?.issueKey;
  // …
},
```

## Registering an artifact type

An artifact type gives `produces` / `consumes` a typed schema. Mint it with `defineArtifactType`, register it in `register()` and pass the SAME object to the action's `produces` / `consumes`: the id is a branded `ArtifactTypeId`, so a hand-typed string does not compile and a rename cannot leave the two out of step.

```ts
import {
  automationArtifactTypeExtensionPoint,
  defineArtifactType,
} from "@checkstack/automation-backend";

export const issueArtifactType = defineArtifactType({
  id: "issue", // persisted: stored artifacts reference `{pluginId}.issue`
  label: "Jira issue",
  schema: z.object({ issueKey: z.string(), issueUrl: z.string().url() }),
});

const artifactTypes = env.getExtensionPoint(automationArtifactTypeExtensionPoint);
artifactTypes.registerArtifactType(issueArtifactType, pluginMetadata);
```

The artifact's `data` is validated against this schema before persistence; the local id is namespaced to `{pluginId}.{id}` (e.g. `integration-jira.issue`).

## Registering a pure filter

Plugins can contribute template filters through `automationFilterExtensionPoint`. Filters MUST be pure and synchronous - the engine evaluates them inline during rendering, with no async or I/O.

```ts
import { automationFilterExtensionPoint } from "@checkstack/automation-backend";

const filters = env.getExtensionPoint(automationFilterExtensionPoint);
filters.registerFilter(
  {
    name: "percent",
    signature: "percent(decimals)",
    description: "Format a 0-1 ratio as a percentage string.",
    filter: (value, decimals) => {
      const n = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(n)) return value;
      return `${(n * 100).toFixed(typeof decimals === "number" ? decimals : 0)}%`;
    },
  },
  pluginMetadata,
);
```

A filter whose name collides with a built-in is skipped with a warning rather than overwriting it.

## Exposing reactive state

Domain state (an incident's status, a maintenance window, a system's health) is made reactive through the separate `automation.entity` extension point, not as a hand-rolled change hook. `defineEntity` is a reactive wrapper: the plugin keeps owning its state and passes a `read` accessor, and every write goes through `handle.mutate`. Resolve `entityExtensionPoint` and call `defineEntity` to get a typed, reactive entity; declare `triggers` on the entity to map a change to the trigger event id(s) it fires, and use `onEntityChanged` to react to another plugin's changes.

```ts
import { entityExtensionPoint } from "@checkstack/automation-backend";

const entity = env.getExtensionPoint(entityExtensionPoint);
const handle = entity.defineEntity({
  kind: "incident",
  state: IncidentEntityStateSchema,
  read: (ids) => incidentService.getManyEntityStates(ids),
});
```

See [the entity state machine](/checkstack/developer-guide/backend/automations/entity-state-machine/) for the full API, the non-reactive escape hatch, delivery semantics, and runnable examples.
