---
title: Registering AI tools from a plugin
description: "Add AI assistant tools from any plugin, through the tool and guidance extension points or with `ai` metadata on a contract procedure."
---

AI tools are owned by the plugins whose domain they act on, not by `ai-backend`. A plugin contributes tools by registering them through `ai-backend`'s extension points from its own `init`. The dependency direction is always plugin -> `@checkstack/ai-backend-api`; `ai-backend` never depends on a capability plugin's `*-common`. This is the contract an external plugin author follows, and it is exactly how the first-party health-check and automation tools are wired.

## How tools reach the registry

- **Contract `ai` metadata (default).** Every `public` / `authenticated` / `user` procedure declares an `ai` block in its contract: `{ label, effect, description }` to expose it, `{ exclude: "reason" }` to keep it out, or `{ handTool: <AiToolRef> }` when a hand-authored workflow tool already covers it. `ai-backend` reads `hostServices.contractRegistry` and builds the tool for you, including a real `execute` that calls the procedure as the user and, for mutate/destructive effects, a generated `dryRun` that validates the input against the procedure schema (every issue at once) and returns a readable confirm card (shape it with `ai.preview`). A plain single-procedure write therefore needs no hand-written tool. It re-syncs on `onChange` and on unregister, so there is nothing to register by hand. A read tool may add `callAssistant: true` to be offered to the phone call assistant (it never receives a tool without that opt-in, and never a write tool). Add `callAssistantFirst: true` when the tool answers a usual question of a call, so it is loaded from the first step.
- `aiToolExtensionPoint` - register a hand-authored tool (a `RegisteredAiTool` with its own `execute` / `dryRun`) for what no single procedure expresses: cross-procedure propose/apply workflows, capability catalogs, script-context tools, URL probes, anything self-contained.
- `aiGuidanceExtensionPoint` - contribute a guidance section (`{ id, title, body, tools }`) that is rendered into the prompt only for principals who can use one of the listed tools.

> [!NOTE]
> A `handTool` pointing at a tool that does not exist is reported at startup.

The extension points live in the contract package `@checkstack/ai-backend-api` (extension points, `RegisteredAiTool`, `AiGuidanceSection`, `ToolValidationError`, the `aiHooks`, the service refs), so a contributing plugin does not depend on the heavy `@checkstack/ai-backend` implementation. `ai-backend` registers them in its `register()`, so `env.getExtensionPoint(...)` resolves.

## Register a hand-authored tool

```ts
import { aiToolExtensionPoint, type AiToolContribution } from "@checkstack/ai-backend-api";
import { MyApi, myAccess } from "@acme/my-common";

function buildMyAiTools(): AiToolContribution[] {
  return [
    {
      id: "doThing", // the tool "my.doThing"
      // REQUIRED human name, written by your plugin and shown in the chat status
      // line, the approval card and tool pickers. Never derived from `id`.
      label: "Do the thing",
      description: "Do the thing. Requires confirmation before it takes effect.",
      effect: "mutate", // "read" | "mutate" | "destructive"
      input: MyDoThingInputSchema,
      requiredAccessRules: [myAccess.manage.qualifiedId],
      // `rpcClient` is the USER-SCOPED client: it re-enters the router as the
      // originating user, so the procedure's own handler authz (access rules +
      // per-resource/team scope) applies. Resolve the plugin client INSIDE the
      // handler from this arg. NEVER capture a trusted service client at factory
      // scope - that bypasses the user's authorization (privilege escalation).
      dryRun: async ({ input, principal, rpcClient }) => ({ summary: "...", payload: input }),
      execute: async ({ input, principal, rpcClient }) =>
        rpcClient.forPlugin(MyApi).doThing(input),
    },
  ];
}

// in registerInit({ init }):
const aiToolExt = env.getExtensionPoint(aiToolExtensionPoint);
for (const tool of buildMyAiTools()) {
  aiToolExt.register(tool);
}
```

A local `id` is qualified to `<pluginId>.<id>` on registration, and that is the name a model calls; an already-qualified id must be in your own namespace (e.g. `my.doThing` for plugin `my`), otherwise registration throws. Set `aliases` to keep an old name resolving after a rename. `mutate`/`destructive` tools route through [propose and apply](/checkstack/developer-guide/ai/propose-apply/) in chat: the user confirms a card first. Over MCP they apply directly.

> [!IMPORTANT]
> Always call plugin procedures through the `rpcClient` handed to `dryRun` /
> `execute`. It is bound to the user who triggered the tool, so original
> access controls (including team-scoped resources) still apply, scoped to that
> user. A tool must not broaden what the user can access just because the
> request arrived via a tool or MCP function.

## Expose a procedure through contract metadata

```ts
import { proc } from "@checkstack/common";

export const myContract = {
  listThings: proc({
    userType: "authenticated",
    access: [myAccess.thing.read],
    ai: {
      label: "List things", // REQUIRED human name of the tool
      effect: "read",
      description:
        "List things with their status. Use {{tool:catalog.listSystems}} first to resolve a system name to its id.",
    },
  }).output(ThingListSchema),
};
```

Every tool carries a REQUIRED `title`: a short, sentence-case human name ("List things", "Search documentation"). The plugin that owns the tool writes it; the platform never derives a name from the tool id, so a tool without a title does not typecheck and `bun run check:ai-surface` rejects an empty title, a title that is just the id, and a title another tool already uses. The chat status line, the approval and applied cards, and the MCP `title` all show it. A tool the registry no longer knows (an old stored conversation) is shown as "Unknown tool", never as its id.

The tool name defaults to `<pluginId>.<procedureKey>` (provider-safe form: `.` becomes `_`). `{{tool:<name>}}` placeholders in descriptions are resolved to the real provider-safe names; an unresolvable placeholder throws in a test-covered validation and is logged at startup.

### Name the records on the confirm card

A confirm card never shows a record id. For every write tool the platform replaces each id in the summary, the changes and the rows with the record's name, read as the caller. "Unknown <thing>" means the record does not exist or the caller may not see it. A lookup that failed reads "a <thing> (name could not be loaded)". A hand-authored tool declares `names` on the tool itself.

It finds the record type from the procedure's `instanceAccess`, an `x-resource` hint, or the field name (`systemId` is a system, `teamId` is a team). Team-scoped resources are named by the resolver you register with `env.registerResource`. For any other id field, declare how to name it in `ai.names`, keyed by the field path without indexes:

```ts
ai: {
  label: "Delete update",
  effect: "destructive",
  description: "Delete one update of an incident.",
  names: {
    // Read the incident as the caller and take the matching update.
    id: {
      noun: "update",
      read: {
        procedure: "getIncident",
        args: { id: "incidentId" },
        items: "updates",
        label: "{current.message}",
      },
    },
  },
  preview: { summary: "Delete update \"{input.id}\" from {input.incidentId}." },
},
```

A field can also name a resource type (`{ resource: "auth.users" }`), take it from a sibling field (`{ resourceFrom: "objectType" }`), be meant to be read (`{ readable: true }`) or be a handle the platform issued (`{ internal: true }`). An `args` value of `$id` runs a single-record read once per id, `input` sets fixed input such as the largest `limit`, `$ids` passes all ids to a list with an id filter, and `each` runs the read once per item of another list. For a paged list set `paging` to `"offset"` or `"cursor"`, so the pages are followed until the ids are found. Set `partial: true` when the list does not hold every record the id may point at. `scripts/ai-card-names.test.ts` fails when a generated tool has an id field with no naming or a read path its procedure's output lacks, and `bun run check:ai-surface` fails for a hand-authored tool with an unnamed id field.

### Lean the result for the model with `projectResult`

A read procedure built for the UI often returns more than the model needs (opaque ids it only echoes, denormalized fields). Since the chat loop replays history verbatim every turn, verbose rows burn context repeatedly. An optional `projectResult` maps the procedure's FULL output into a leaner model-facing shape - applied by the shared executor after the procedure runs as the principal, so authorization and the audit log see the full result unchanged:

```ts
ai: {
  title: "List things",
  effect: "read",
  description: "List things. Read-only.",
  // Drop fields the model doesn't need before they enter its context window.
  projectResult: (out) => ({ things: out.things.map((t) => ({ name: t.name, status: t.status })) }),
},
```

Keep `projectResult` defensive (return the input unchanged on an unexpected shape): the generic [result clamp](/checkstack/developer-guide/ai/chat/) is the backstop, so a mismatch never crashes the read. For broad "how often / how much over a period" questions, prefer exposing an AGGREGATE procedure (counts/percentiles) over a row-returning one - far cheaper than leaning thousands of rows. `healthcheck.runStats` is the reference example; `healthcheck.runHistory` keeps a `projectResult` for the small-window case.

### Expose a create that returns a secret

A create that mints a credential (an application secret, a satellite token, a source webhook secret) can still be exposed: declare it `mutate` and give it a `projectResult` that redacts the secret. The executor applies `projectResult` to write results as well, in every transport, so the model confirms the change without the secret ever entering its context, while the UI keeps the full result. Say in the description that the operator reveals or rotates the secret in the UI. Procedures that rotate a secret, or that take a password as input, stay `exclude`d because their whole purpose is the credential.

```ts
createApplication: proc({
  ai: {
    label: "Create application",
    effect: "mutate",
    description: "Create an application. The secret is redacted; the operator reveals it in the admin UI.",
    projectResult: (out) => ({ ...(out as object), secret: "[redacted]" }),
  },
  // ...
}),
```

### Project a system-scoped read so the model can attribute data

A global "list everything" read is convenient, but if its rows carry no system
attribution the model cannot answer "which of these belongs to system X" - it
can only guess. Project the per-system read too, keyed by `systemId`, so the
model can resolve the question instead of inferring it. The assistant resolves a
system NAME to its id with `catalog.listSystems`, then calls your system-scoped
tool with that id; a `parent` instance-access mode
(`{ by: "parent", type: catalogResourceTypes.system, action: "read", idParam: "systemId" }`) on
the source procedure keeps it team-scoped for free.

`healthcheck.listSystemChecks` (projecting `getSystemConfigurations`) is the
reference example: `healthcheck.status` lists every check globally with no
system mapping, so the per-system projection is what lets the assistant say
"check Y is the one assigned to system X" rather than guessing. When you expose a
global list, ask whether the model will also need it sliced per system - and if
so, project both, with the description pointing at `catalog.listSystems` for id
resolution.

## Make every UI surface usable by agents

Anything a user can build or change in the UI, an agent must be able to do as well, over chat and MCP, with the same permissions and validation. For each new surface:

- **Discoverable:** every procedure it calls declares `ai`; a surface built from pluggable parts gets a read tool that lists the parts registered on this instance.
- **Understandable:** each configurable part is described as data (a zod schema served as JSON Schema, an example, and which tools find the ids it needs), plus a guidance section on how to do the task well.
- **Proposable and editable:** creating and changing it goes through a `mutate` tool whose `dryRun` validates the whole draft and returns every problem at once, with a before -> after `diff` for edits.

Keep one definition for UI and AI: put the schema and its AI guide in your `*-common` package so the frontend renders from it and the backend registers it. The dashboards plugin is the reference: `dashboards.getBuildingBlocks`, `dashboards.propose` and the data source specs described in [System dashboards](/checkstack/developer-guide/frontend/dashboards/#ai-agents).

```ts
// dashboards-backend init: discovery, validated proposals, guidance
aiToolExt.register(createGetBuildingBlocksTool({ registry, getCapabilities }));
aiToolExt.register(createDashboardsProposeTool({ registry }));
for (const section of buildDashboardsGuidance()) aiGuidanceExt.register(section);
```

## Why ai-backend stays plugin-agnostic

`ai-backend` is the AI platform: the tool registry + resolver, the projection mechanism, the chat agent loop, the MCP server, propose/apply, and a few genuinely cross-plugin tools (docs grounding, URL probe). It imports no capability plugin's `*-common`. Pure, shareable helpers a tool author needs - `computeFieldDiff`, the capability-summary helpers, `ScriptContextKind` - live in `@checkstack/ai-common`; `resolveScriptContext` is exported from `@checkstack/ai-backend-api`. So a third-party plugin can author rich AI tools (including assertion diffs and script-context grounding) using only the platform packages, and adding or removing a plugin never touches `ai-backend`.
