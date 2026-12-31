---
title: Tool registry
description: The AiTool contract, the register and expose extension points, effect classification, and the principal-to-allowed-tools resolver.
---

The tool registry is the spine of the AI platform. Plugins contribute tools through `aiToolExtensionPoint` or by projecting a procedure, the resolver decides which tools a principal may see, and one serializer turns a tool into the JSON Schema both transports consume. This page is the reference for those contracts.

## The AiTool contract

A tool is a transport-agnostic, callable descriptor. The same shape backs both the chat agent loop and the MCP server.

```ts
import { z } from "zod";

export interface AiTool<TInput = unknown, TOutput = unknown, TPrincipal = unknown> {
  /** Your local id; qualified on registration, e.g. "automation.propose". It is the tool name a model sees. */
  id: string;
  /** REQUIRED short, sentence-case human name ("List systems"); never derived from `id`. */
  label: Text;
  /** Model-facing description (becomes the OpenAI / MCP tool description). */
  description: ModelText;
  /** zod input; serialized to JSON Schema via toJsonSchema() for both transports. */
  input: z.ZodType<TInput>;
  /** Optional zod output; documents the tool result shape to the model. */
  output?: z.ZodType<TOutput>;
  /** Effect classification. REQUIRED. Never inferred from the verb. */
  effect: "read" | "mutate" | "destructive";
  /** Fully-qualified access-rule IDs: same vocabulary autoAuthMiddleware enforces. */
  requiredAccessRules: string[];
  /** Optional dry-run for mutate / destructive tools. */
  dryRun?(args: { input: TInput; principal: TPrincipal }): Promise<unknown>;
  /** The actual call. For mutate / destructive this is only reached via apply. */
  execute(args: { input: TInput; principal: TPrincipal }): Promise<TOutput>;
}
```

## Effect classification

Every tool declares an `effect`. It is required and is never inferred from the procedure verb, because a `mutation` operation type is not the same as a destructive effect.

- `read` tools auto-run. A read has no side effect outside the platform, and the caller chooses neither an address nor code. A test of a draft connection, a probe of a URL and a script run are `mutate`, even when they store nothing.
- `mutate` and `destructive` tools are gated behind the two-step [propose then apply](/checkstack/developer-guide/ai/propose-apply/) flow. `destructive` is for deleting data, revoking access, acting as another user and installing code, and always needs a person.
- A `mutate` tool can declare `destructiveWhen` for inputs that need the same care (see [Permission mode](/checkstack/developer-guide/ai/permission-mode/)).

Tools are owned by the plugins whose domain they act on: each plugin registers its own through these extension points from its own init, and `ai-backend` never depends on a capability plugin. For a worked, end-to-end example see [Registering AI tools from a plugin](/checkstack/developer-guide/ai/registering-tools/).

## Where steering lives: description vs system prompt

Trigger guidance for a tool, the "call this WHEN..." and "pass an id, not a name" rules, belongs in that tool's own `description`. It then travels with the tool across both transports and cannot drift from a separate prompt edit. The chat [system prompt](/checkstack/developer-guide/ai/chat/) carries only cross-tool strategy that no single tool can own (for example "do not answer a health question from one source; fan out across these tools, and do not stop at the first hit") and the universal id-discipline rule.

The conversation's permission mode is stated once, by the system prompt's permission-mode line, never by mutating tool descriptions at wire time. A tool's `description` is therefore identical in `approve` and `auto` mode, so tool identity stays decoupled from conversation state. Do not append a per-mode note ("(auto-applied...)", "(requires human confirmation...)") to a description, and do not claim who approves a change ("a person must approve", "never deletes directly"). Descriptions reach MCP clients verbatim, where a write applies directly once the client's own tool approval passes; state the effect plainly ("Deletes the group and its system memberships; this cannot be undone.") and leave the chat propose and confirm flow to the system prompt.

## Path 1: hand-authored composite tools

Register a purpose-built tool through `aiToolExtensionPoint.register` when the model needs a coarser or curated surface than raw CRUD. A local id is qualified with the registering plugin id; a dotted id must already start with your plugin id, otherwise registration throws (a plugin cannot publish a tool inside another plugin's namespace). Two plugins claiming one tool name also throw, naming both. Every tool MUST carry a `title` (a `Text`, the plugin-written human name shown in the chat status line, approval cards and pickers; it is never derived from the id) and may carry a `category` and `icon` for the approval and picker UI, and `callAssistant: true` to opt a read tool in to phone calls (see below).

```ts
import { aiToolExtensionPoint } from "@checkstack/ai-backend-api";
import { z } from "zod";

// The handle is bound to your plugin: there is no plugin metadata argument.
env.getExtensionPoint(aiToolExtensionPoint).register({
    id: "summarize", // the tool "incident.summarize"
    aliases: ["incident.digest"],
    label: "Summarize incidents",
    description: "Summarize open incidents for a system.",
    effect: "read",
    input: z.object({ systemId: z.string() }),
    requiredAccessRules: ["incident.incident.read"],
    execute: async ({ input, principal }) => {
      // ... call into your plugin's services as the resolved principal
      return { summary: "..." };
    },
  });
```

## Path 2: contract-driven exposure

Declare an `ai` block on the contract procedure. `ai-backend` auto-projects it from `hostServices.contractRegistry`: the input schema and access rules are read verbatim, so nothing is duplicated, and the generated `execute` calls the procedure through a user-scoped RPC client.

```ts
listIncidents: proc({
  userType: "authenticated",
  access: [incidentAccess.incident.read],
  instanceAccess: { by: "listFilter" },
  ai: {
    label: "List incidents",
    effect: "read",
    description: "List incidents with optional status/system filters. Read-only.",
  },
}),
```

Four variants exist: a read tool `{ title, effect: "read", description, name?, transports?, core?, projectResult? }`, a mutation tool `{ title, effect: "mutate" | "destructive", description, preview?, ... }`, `{ exclude: "reason" }` and `{ handTool: <AiToolRef> }`. A mutation tool is GENERATED: its dry run validates the input against the procedure schema (all issues at once), renders the `preview` summary and diff (or the first sentence of `description`), and its `execute` calls the procedure as the user with the same access rules. A dangling `handTool`, an invalid block or a name clash with a hand-authored tool is reported at startup and logged as an error. Hand-written tools stay only for cross-procedure workflows (`healthcheck.propose`, `automation.propose`, `dashboards.propose`) and tools with no procedure behind them.

### Tool names and aliases

A projected tool is named `<pluginId>.<procedureKey>` unless `ai.name` overrides it. Descriptions may refer to a tool as `{{tool:<pluginId>.<procedureKey>}}` or by its overridden name, and both resolve: the registry registers `<pluginId>.<procedureKey>` as an alias of every projected tool, and the `<pluginId>.<procedureKey>` of a procedure that declares `handTool` as an alias of the hand-authored tool that covers it. `resolveName` always prefers a real tool name over an alias, so an explicit `ai.name` is never hijacked by another procedure's default spelling.

```ts
registry.register(tool, { aliases: ["healthcheck.getConfigurations"] }); // extra spelling
registry.addAlias({ alias: "automation.createAutomation", target: "automation.propose" });
registry.resolveName("healthcheck.getConfigurations"); // -> "healthcheck_status"
```

### Non-object inputs

Providers and MCP require tool arguments to be a JSON object. A procedure whose input is a bare value (for example `deleteRole(id: string)`) is exposed with the input `{ value }` and unwrapped before the call. A procedure with a `z.void()` input is exposed with an empty object and called with no input. An object input is used unchanged.

### The whole-surface drift guard

`bun run check:ai-exposure` proves every procedure declares its exposure. `bun run check:ai-surface` (`scripts/check-ai-surface.ts`, wired into the PR checks) builds the real tool set the platform serves: every contract projection, plus every plugin's hand-authored tools and guidance instantiated with stubbed services, registered through the production extension-point wiring. It fails on:

- a tool name that is not provider-safe or is registered twice, and an alias that points at no tool;
- a `<pluginId>.<procedureKey>` of a projected or `handTool` procedure that does not resolve;
- a recorded tool name or alias (`scripts/fixtures/ai-tool-names.json`) that disappeared, changed effect or now points elsewhere (tool names are stored in memories, skills and conversations; re-record with `--update-tool-names` only after a forward-only data migration);
- a mutation `preview` whose `current.procedure` or argument does not exist;
- a `{{tool:...}}` placeholder that resolves to nothing in a tool description, a guidance body or a chat, headless or MCP prompt, and a prompt section gated on a tool that does not exist;
- a dotted tool name typed as plain text instead of a placeholder, and any placeholder or dotted tool name inside a schema field description (placeholders are not resolved there);
- a `handTool` target that is not a registered hand-authored tool;
- an input schema that `toInputJsonSchema` (the serializer MCP and chat use) does not turn into a JSON object schema, or an output schema `toJsonSchema` cannot convert;
- a tool description that claims who approves a write ("a person must approve", "never deletes directly", "confirmation card"), because descriptions are served to MCP clients where no confirmation card exists;
- a backend package that registers hand-authored tools or guidance but is not instantiated by the guard. Add new registering packages to `HAND_AUTHORED_SOURCES` and `registerHandAuthored` in the script.

The checks themselves are pure functions in `scripts/check-ai-surface.logic.ts` with unit tests.

## Transports and core tools

`RegisteredAiTool` carries two optional fields. `transports` restricts a tool to `chat`, `mcp` or `automation` (default: all); `ai.askOperator` is chat-only. `core: true` marks the small set offered to chat and headless agents without discovery (the docs tools, `system.issues`, `ai.searchMemory`, `ai.findTools`). `resolveTools(principal, { transport })` filters by transport.

## Discovering tools with `ai.findTools`

Chat and headless runs start with only the core tools active. The model calls `ai.findTools({ query, limit })` to search the tools its principal may use; the matches are activated for the following steps via `prepareStep` / `activeTools`. Activation is persisted on the conversation (`ai_conversations.activated_tools`), so it survives across turns.

## One executor

`executeTool` is the single transport-agnostic executor used by chat reads, propose/apply, auto-apply, the headless agent runner and MCP. It always runs as the user, refuses service principals, transport mismatches and forbidden tools, validates the input, runs `execute`, and returns `{ output, modelOutput }` where `modelOutput` is `projectResult` followed by the result clamp. This applies to every effect: a mutate or destructive result is projected too, so a create that returns a one-time secret can redact it. The raw `output` stays available to the UI and the audit trail. The same `shapeResultForModel` runs for the headless agent runner, the MCP mutator and the chat auto-apply card (the model sees the projected `result`, the applied card in the UI keeps the raw one). A result the operator applies by hand in chat never reaches the model at all; it only gets the proposal summary.

```ts
const { output, modelOutput } = await executeTool({
  tool, input, principal, transport: "chat", rpcClient, resolver,
});
```

## Guidance sections

```ts
env.getExtensionPoint(aiGuidanceExtensionPoint).register({
  id: "incidents",
  label: "Working with incidents",
  body: "Resolve the system with {{tool:catalog.listSystems}} before filing an incident.",
  tools: ["incident.createIncident"],
});
```

`buildGuidanceSections({ principalTools })` returns only the sections whose tools the principal holds. Ids are qualified with the contributing plugin id, and duplicate ids throw.

### Output slimming with `projectResult`

A projected read tool's raw output is often shaped for the UI, not for a
model context. `projectResult` is the per-projection hook that maps the
FULL router output to a lean, model-facing shape. Two rules govern it:

- **It only affects the model.** The executor runs the live procedure as
  the principal and audits the FULL result; UI/RPC callers are untouched. Slimming
  can therefore never hide anything from authorization or audit.
- **Slim when the output is unbounded or echoes opaque data.** Drop
  unbounded records (attributes, labels, resource maps), clamp free-text
  fields, and remove ids the model would only echo back. Keep aggregates
  and the fields a follow-up question needs. Write the mapper defensively
  (`safeParse`; on shape mismatch return the output unchanged) - the
  generic per-call result clamp is the last-resort backstop, not a license
  to skip slimming.

Precedents: `healthcheck.runHistory` (drops opaque ids, keeps
timestamp/status/latency), `tracestream.getTraceSummary` (reduces every
span to seven scalar fields - a raw waterfall with attribute records would
blow the context), `logstream.searchLogs` (clamps bodies, drops
attribute/resource records). Aggregate siblings with small bounded outputs
(`healthcheck.runStats`, `tracestream.serviceStats`,
`metricstream.metricBuckets`) project directly, and their raw-rows
counterparts' descriptions steer the model toward them for "how often /
how much" questions.

## The resolver

The resolver maps a principal to the subset of registered tools it may see or call. A tool is allowed if and only if every entry in `requiredAccessRules` is satisfied by the principal's `accessRules`, with the `"*"` admin escape.

```ts
import { createAiToolResolver } from "@checkstack/ai-backend";

const resolver = createAiToolResolver({ registry });
const tools = resolver.resolveTools(principal); // tools the principal may see
const ok = resolver.isAllowed({ principal, tool }); // re-checked at execute / apply
```

This sync form is the exact predicate `autoAuthMiddleware` applies to global rules. Every transport uses the async twins, which also offer a tool to a caller who lacks the global rule but holds a team grant that authorizes the procedure (the verdict the frontend's `useProcedureAccess` reaches):

```ts
const tools = await resolver.resolveToolsAsync(principal, { transport: "chat" });
const ok = await resolver.isAllowedAsync({ principal, tool });
```

A projected tool carries a `teamGate` (`{ ruleId, objectType, action }`) derived from the procedure's `instanceAccess` with `resolveProcedureGate`; global-only procedures have none. A caller is offered a gated tool when the only rule they lack is the gate's rule and they hold a team grant of `objectType` (a creator grant counts, as for the `type` mode). The grant lookup fails closed, and a scope-narrowed principal still sees only what its rules allow. The handler is the single enforcement point: the resolver is defense in depth, not the authorization boundary.

## The serializer

`serializeTool` turns a registered tool into its transport-facing descriptor. It wraps the platform `toInputJsonSchema()` for the input and `toJsonSchema()` for the output, the same JSON Schema substrate the OpenAPI generator uses. The input schema is generated in zod's input mode, so a field with a `.default()` (for example `offset`) is optional in the advertised schema instead of listed under `required`; a strict MCP client that validates arguments client-side would otherwise reject a call that omits it. There is no second serializer to drift. The descriptor carries only JSON Schema and metadata, never an executor closure or any secret value.

```ts
import { serializeTool } from "@checkstack/ai-backend";

const descriptor = serializeTool({ tool });
// { name, description, effect, inputSchema, outputSchema?, requiredAccessRules }
```

## Introspection

The `listTools` RPC (gated by `ai.tools.manage`) returns the serialized resolver output for the calling principal.

```ts
const { tools } = await aiClient.listTools();
```

## Related

The resolver output drives both transports: the [MCP server](/checkstack/developer-guide/ai/mcp-server/) lists and runs read tools, and the [internal chat](/checkstack/developer-guide/ai/chat/) offers the same set to the model. The principal a tool is filtered against is produced by [OAuth scope narrowing](/checkstack/developer-guide/ai/oauth-and-scopes/), and mutating tools are gated by [propose and apply](/checkstack/developer-guide/ai/propose-apply/). The resolver predicate (which mirrors the authorization middleware and can never widen a principal) is regression-guarded in `core/ai-backend/src/resolver.test.ts` and `core/ai-backend/src/hardening/handler-authz.test.ts`. See the [AI platform overview](/checkstack/developer-guide/ai/) for the full security model.
