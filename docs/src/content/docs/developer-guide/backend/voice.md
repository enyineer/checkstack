---
title: Voice platform
description: Call flows, the flow node type extension point, the call interpreter, and the voice provider, speech and call assistant extension points.
---

The voice platform places phone calls with a script people can change. It is a platform plugin (`core/voice-*`): the on-call plugin and the notification system use it, never the reverse. A provider plugin (SIP, Twilio) depends only on `@checkstack/voice-backend-api`.

```text
core/voice-common       call flow graph model, node type catalog and port data, structure validator, template rendering, RPC contract
core/voice-backend-api  flow node type extension point, flow compiler/interpreter/validator, VoiceProvider, TtsEngine, SpeechToTextEngine, CallConversationEngine, audio helpers
core/voice-backend      tables, RPC, the built-in flow node types, TTS (speech library engines), call records, the `voice` notification strategy
core/voice-frontend     call flow list and the call flow editor (canvas and phone outline), the editors of the built-in node types
```

## The call flow model

A flow is a **graph**: `{ nodes, edges, entryNodeId }`. A node has named **output ports**; an edge connects `{ nodeId, port }` to the node that runs next, and there is at most one edge per output. Texts of the built-in node types are `Localized` maps (`{ en: "..." }`) with English as the fallback. Every node may carry an optional canvas `position`; the stored shape is `FlowGraphSchema` in `core/voice-common/src/call-flow.ts`.

What a node **does** is open. A node is an **envelope** (`id`, `type`, `position?`, `configVersion?`) plus the fields of its node type, stored flat beside it. `type` is a plugin-qualified node type id; the platform asks the registered node type for the schema, the ports and the behavior of every node.

```ts
type FlowNode = { id: string; type: string; position?; configVersion?; [field: string]: unknown };
type FlowEdge = { from: { nodeId: string; port: string }; to: string };
```

The voice plugin itself contributes six node types through the same extension point a plugin uses (see [Contributing a flow node type](#contributing-a-flow-node-type)):

| Node type | Fields | Output ports |
|---|---|---|
| `voice.say` | `source: "fixed" \| "assistant"`, `text`, `instruction?`, `maxWords?`, `fallback?`, `budgetSeconds?` | `next` |
| `voice.keypress` | `prompt`, `keys`, `timeoutSeconds`, `maxRetries` | one per offered key (`"1"`, `"#"`), `no-answer`, `invalid` |
| `voice.listen` | `prompt`, `keys`, `intents: { id, label, phrases }[]`, `mode: "keywords" \| "assistant"`, `timeoutSeconds`, `maxSeconds`, `maxRetries`, `transcribeSeconds?`, `assistantSeconds?` | `intent:<id>` per spoken answer, one per fallback key, `no-answer`, `not-understood` |
| `voice.pause` | `seconds` | `next` |
| `voice.action` | `action: "acknowledge" \| "escalate" \| "decline"`, `confirm?` | none (terminal: the card ends the call) |
| `voice.hangup` | `text?` | none (terminal) |

Node type ids are persisted on every node, so they are qualified with the contributing plugin and never change. Migration `0007_qualify_flow_node_types` rewrote the unqualified ids (`say`) that stored flows and stored calls carried before node types were open.

**Outcome cards are end cards.** `voice.action` is one node type with three variants (Acknowledge, Escalate, Decline) that show as distinct palette cards. It is terminal: its `enter` says the confirmation and ends the call with the outcome (`CallOutcome` is `acknowledge`, `escalate`, `decline`, `timeout` or `hangup`). Behaviour is never a setting on a decision card: what `escalate` does lives in the on-call plugin, which reads the outcome from `voice.call.finished` (see the on-call guide), so a plugin that contributes its own end card does the same. One node type with an `action` field (rather than three types) keeps the validator's `recordsOutcome` rule and the editor's variant palette working unchanged; a plugin adds an outcome by contributing a node type of its own. Migration `0009_outcome_cards_terminal` folded what followed an outcome card (fixed Say cards, then a Hang up) into its `confirm` and dropped the `done` edge.

**Ports are data.** A node type declares its ports as `PortDeclaration`s (`fixed` or `list`, see `flow-node-type.ts`) derived from the node's own configuration, for example "one port per item of `intents`, named `intent:{id}`, labeled `Says: {label}`". Data (not a function) is what lets the server-side validator and the editor in the browser compute the very same ports from `resolvePorts` / `outputPortsOf({ node, catalog })`. An output with no edge is an `unconnected-output` error: a call ends only at a `voice.hangup` node (ending a call is never a setting on an output; the old `endPorts` field was converted into Hang up nodes by migration `0008_hangup_nodes_for_end_ports`). `ports.test.ts` is a guard: every node type must declare its ports, and the validator must report each of them as unconnected until it is connected.

**The catalog.** The backend serves every registered node type as a `FlowNodeTypeInfo` (`listFlowNodeTypes`): label and description resolved to strings, icon, category, ports, the JSON Schema of its configuration, the configuration of a new node, its variants (the palette shows "Acknowledge" and "Decline" as two variants of `voice.action`), and flags the validator needs (`asksCaller`, `recordsOutcome`, `textFields`). The pure functions of `voice-common` (`validateCallFlow`, `newFlowNode`, `outlineOrder`, ...) take a `FlowNodeCatalog` built from it, so a plugin's node type is validated and edited like a built-in one.

**Validation.** `validateFlowGraph({ graph, nodes })` (backend, async) parses every node's configuration with its node type's `Versioned` schema (migrating a node saved at an older `configVersion`), runs the type's own `validate`, then the shared structure checks of `validateCallFlow({ graph, catalog, configIssues })`. The backend runs it on save and returns the graph **normalized**: every node migrated to its type's current version and defaulted by its schema. The editor runs the structure checks locally and asks `validateFlow` (debounced) for the configuration checks, because a plugin's zod schema cannot travel to the browser. Every issue is `{ severity, code, message, nodeId?, port? }` so the editor can pin it on the node and output. The codes are listed in `FLOW_ISSUE_CODES`: `schema`, `node-config`, `unknown-node-type`, `duplicate-node-id`, `missing-entry`, `edge-source-not-found`, `edge-port-invalid`, `duplicate-edge`, `edge-target-not-found`, `unconnected-output`, `unreachable-node`, `loop-without-limit`, `no-acknowledge`, `unknown-variable`, `unbalanced-braces`, `missing-fallback`, `missing-english`. Connections are checked even while a text is still missing, so a new node shows all its problems at once. A node whose type is no longer installed (its plugin was uninstalled) is reported as `unknown-node-type` and kept exactly as stored: reading, saving and previewing a flow never drops it.

**Loops.** A graph may loop, but every loop must pass through a node that asks the caller (`asksCaller: true`; `voice.keypress` and `voice.listen`). Such a node declares a retry limit (`maxVisits` of its `wait` step) and the interpreter counts every entry into it (whatever edge led there): past it the call ends as a `timeout`. `loop-without-limit` rejects a cycle made only of nodes that never ask the caller, which would run forever.

The AI parts of a call have time budgets a flow can set, with platform defaults (compiled into every node, so a provider never guesses): `budgetSeconds` of an assistant-written `voice.say` node (default 4, at most 15), and `transcribeSeconds` (default 10, at most 30) and `assistantSeconds` (default 6, at most 20) of a `voice.listen` node. Past a budget the fallback text is spoken, the answer counts as not heard, or the node asks again; a call never waits longer. See [Speech recognition latency](#speech-recognition-latency).

`compileCallFlow({ flow, locale, variables, nodes })` (async) compiles every node with its node type: the locale is resolved (falling back to `en`), `{{variables}}` are rendered (values are sanitized for speech), each node's edges are folded into `routes` (port to node id) and the result is the `CompiledCallFlow` a provider receives (`{ flowId, locale, messages, entryNodeId, nodes }`). A compiled node is `{ id, type, routes, compose?, ...the node type's compiled fields }`. It throws a `FlowCompileError` naming the node when its type is not installed or its configuration does not parse. The stored flow lives in `call_flows.graph` (a `jsonb` column); the compiled flow of a placed call in `call_records.compiled_flow`.

`graph.ts` holds the pure edits both editors share (`connect`, `disconnect`, `removeNode`, `replaceNode`, `renameNodeId`, `outlineOrder`, `autoLayout`, `freePosition`): deleting a node removes its edges, changing a node's keys or spoken answers prunes the edges of outputs it lost.

## The interpreter

`interpretCall({ flow, state, event, nodes })` is a pure state machine. It returns the new state and the commands the driver must perform, in order. It knows no node kind: every node is run by the node type registered under its `type`, looked up in `nodes` (`FlowNodeRegistry`).

```ts
import { initialInterpreterState } from "@checkstack/voice-common";
import { compileCallFlow, interpretCall } from "@checkstack/voice-backend-api";

const compiled = await compileCallFlow({ flow, locale: "en", variables, nodes });
let state = initialInterpreterState();
const start = interpretCall({ flow: compiled, state, event: { type: "start" }, nodes });
state = start.state;
// start.commands: [{ type: "gather", stepId: "alert", prompt: "...", timeoutSeconds: 8, maxDigits: 1 }]
const pressed = interpretCall({ flow: compiled, state, event: { type: "digits", stepId: "alert", digits: "1" }, nodes });
// pressed.commands: say("Acknowledged. Thank you."), outcome("acknowledge"), hangup
```

A provider receives `nodes` as `flowNodes` in `placeCall` (and as `host.flowNodes` when it reports through the provider host). Commands: `say`, `gather`, `listen`, `pause`, `hangup`, `outcome`. This command set is the protocol every provider implements, so a node type composes these commands; it cannot invent a new one. Events: `start` (optionally carrying pre-composed assistant texts), `digits`, `speech`, `timeout`, `hangup`. `stepId` in commands and events is the id of the node being asked; the name predates the graph and stays so providers need no change.

What the interpreter asks of a node type: `enter` runs when the call reaches the node and returns a **step**:

- `{ kind: "leave", port, commands?, outcome? }`: run the commands, record the call's decision (`outcome`) and continue through `port`. A `voice.action` node records `acknowledge` this way.
- `{ kind: "end", commands?, outcome }`: run the commands and end the call (`voice.hangup`).
- `{ kind: "wait", command, maxVisits }`: send a `gather` or `listen` command and wait. A node reached more than `maxVisits` times ends the call as a `timeout`.

`onEvent` answers a waiting node's `digits` and `speech` events with `leave`, `ask-again` (speak, then ask the same node again, which counts as a retry) or `ignore`. A `timeout` is handled by the interpreter: every waiting node follows its `no-answer` output.

How the built-in node types use them:

- A key the node offers takes that key's output. A key it does not offer says "Sorry, that key is not valid." and takes `invalid` (keypress) or `not-understood` (listen).
- Speech takes `intent:<id>` of the matched spoken answer (`matchSpeech`, a pure whole-word phrase matcher that ignores low-confidence transcripts), or says "Sorry, I did not understand that." and takes `not-understood`.
- The decision an `action` node recorded (`state.outcome`) wins over the default outcome when the call ends, and a callee who hangs up afterwards still reports it.
- An unconnected output still ends the call at run time (a `timeout` for `no-answer`, otherwise a `hangup`) as a safety net for a stored call or a flow that skipped validation; the editor and the validator never allow one. A node whose type is no longer installed ends the call as a `hangup`.

A provider that runs the flow itself (SIP) drives the interpreter. A provider that hands the flow to a vendor (Twilio) translates the compiled flow. Either way it **reports what happened**, and the platform derives the outcome of every call by running the same interpreter over the reported events.

## Contributing a flow node type

A plugin adds a node type to the call flow editor and to every call: a lookup, a text-to-speech announcement, a menu. Declare it with `defineFlowNodeType`, contribute it on `flowNodeTypeExtensionPoint` (one verb, `register`) and depend only on `@checkstack/voice-backend-api` and `@checkstack/voice-common`.

```ts
import { z } from "zod";
import { createBackendPlugin } from "@checkstack/backend-api";
import { Versioned } from "@checkstack/common";
import { defineFlowNodeType, flowNodeTypeExtensionPoint } from "@checkstack/voice-backend-api";

const menuConfig = z.object({
  message: z.string().min(1, "Say what the menu asks").max(200),
  choices: z.array(z.object({ id: z.string().regex(/^[a-z]+$/), label: z.string().min(1) })).min(1).max(9),
  retries: z.number().int().min(0).max(3).default(1),
});

const menu = defineFlowNodeType({
  id: "menu", // stored as "<yourPluginId>.menu" on every node
  label: "Spoken menu",
  description: "Ask a question; each choice has its own output.",
  icon: "ListOrdered",
  category: "ask",
  // The node's own fields: a Versioned schema. Bump `version` with a migration to change it later.
  config: new Versioned({ version: 1, schema: menuConfig }),
  defaultConfig: { message: "", choices: [{ id: "first", label: "First" }], retries: 1 },
  // Ports as data, derived from the configuration: one per choice, then fixed ones.
  ports: [
    { source: "list", field: "choices", port: "choice:{id}", label: "Chose {label}" },
    { source: "fixed", port: "other", label: "Something else" },
    { source: "fixed", port: "no-answer", label: "No answer" },
  ],
  asksCaller: true, // it waits for the caller and has a retry limit, so loops through it are allowed
  compiled: z.object({ message: z.string(), choices: z.array(z.object({ id: z.string(), label: z.string() })), retries: z.number() }),
  compile: ({ config, ctx }) => ({
    message: ctx.render({ text: { [ctx.locale]: config.message } }), // {{variables}} rendered for this call
    choices: config.choices,
    retries: config.retries,
  }),
  enter: ({ node }) => ({
    kind: "wait",
    maxVisits: node.retries + 1,
    command: { type: "gather", stepId: node.id, prompt: node.message, timeoutSeconds: 5, maxDigits: 1 },
  }),
  onEvent: ({ node, event }) => {
    if (event.type !== "digits") return { kind: "ignore" };
    const choice = node.choices[Number(event.digits) - 1];
    return { kind: "leave", port: choice ? `choice:${choice.id}` : "other" };
  },
  describe: ({ node }) => ({ kind: "Offers", text: node.message }), // one line of the call preview
});

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        env.getExtensionPoint(flowNodeTypeExtensionPoint).register(menu);
      },
    });
  },
});
```

What the platform does with it, with no code of yours beyond the above:

- **Registry.** `voice-backend` keeps node types in an owned registry (`voice.flowNodeType`, ids qualified `<pluginId>.<id>`): a duplicate throws naming both plugins, a node type that cannot be rendered (a bad id, a port declaration the editor cannot read) fails at boot attributed to your plugin, and your node types leave the registry when your plugin is uninstalled.
- **Validation and saving.** Flows that use the node are validated against your `config` (a message such as `nodes.2.message: Say what the menu asks`, pinned on the node), connections are checked with the ports your configuration derives, and the stored node keeps `configVersion` so a later version of your schema migrates it.
- **Calls.** `compile` runs when a call is placed, `enter` and `onEvent` when providers drive the interpreter. A compiled node that no longer parses with `compiled` ends the call instead of running on garbage. `compile` may also return `compose: { instruction, maxWords, budgetSeconds }`: the platform then has the assistant write a text before the call and replaces the compiled `text` field with it (the compiled `text` is the fallback).
- **Editor.** The palette, the node card, the outputs, the inspector's generic form (made from the JSON Schema of `config` by the same form renderer the platform uses elsewhere) and the preview need nothing from your frontend. To replace the generic form with your own editor, contribute it to `FlowNodeEditorSlot`:

```tsx
import { createFrontendPlugin, extensionScope } from "@checkstack/frontend-api";
import { defineFlowNodeEditor } from "@checkstack/voice-common";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [
    defineFlowNodeEditor<MenuConfig>({
      scope: extensionScope({ plugin: pluginMetadata }),
      id: "menu", // the same local id as on the backend
      component: MenuEditor, // ({ node, onChange, locale, idPrefix, info }) => ReactElement
      summary: ({ node }) => `Menu: ${node.message}`, // the line on the node card
    }),
  ],
});
```

A new node starts from `defaultConfig` (plus `configVersion` when your schema is above version 1) and may be incomplete while it is edited; the backend validates it on save. Test a node type end to end the way `core/voice-backend/src/flow-nodes/plugin-node.test.ts` does: register it on a registry with `flowNodeTypeExtensionFor`, validate, compile and interpret a flow that uses it, and check the migration from an older `configVersion`.

## The call flow editor

`core/voice-frontend/src/flow-editor/` edits the graph. Both layouts call the same pure functions (`flow-editor.logic.ts`, `graph.ts`), so they cannot disagree about what a change means.

| Layout | Shown at | What it is |
|---|---|---|
| Canvas | 768px and wider | `@xyflow/react` canvas (`FlowCanvas`, `FlowNodeCard`) with the node inspector beside it (`NodeInspector`) and a palette to add nodes, made from the node types the backend serves |
| Outline | below 768px | A card per node in flow order (`outlineOrder`), a picker per output (`DestinationPicker`) and the inspector in a bottom `Sheet` (`side="bottom"`); a read-only pinch-zoom overview behind a toggle |

Connecting never needs a drag. Drag is one input; **tap to connect** is another: `tapPort` selects an output, `tapNode` connects it to the node activated next (`tapHangup` adds a Hang up node there), and the picker (`applyDestination`) is the third. The canvas nodes and edges are derived from the graph (`toCanvasNodes`, `toCanvasEdges`); a drag, a connection or a delete is written back as a graph edit. Each output is a labeled button (`aria-label` "Press 1 of alert: goes to acknowledge. Select to choose where it goes.") with its own drag handle, so everything is reachable by keyboard. `usePerformance().isLowPower` removes the minimap and the animated edges.

The editor knows no node type by name: palette, icons, ports, summaries and the inspector come from the catalog (`listFlowNodeTypes`) and from the editors plugins contributed to `FlowNodeEditorSlot`; a node type without an editor gets the generic form. The editors of the six built-in node types (`flow-editor/builtin-editors.tsx`) register in that slot like any plugin's. `scripts/flow-node-types-open.test.ts` guards that the flow machinery stays free of node type names.

Problems come from `validateCallFlow` (structure, instantly) and the backend's `validateFlow` (each node's own configuration, debounced), and the script preview from `previewFlow`. They are shown on the node and the exact output, in the problem list (which focuses the node) and in the save bar; the page blocks Save while any exists.

## Assistant decisions

In an assistant-mode `listen` node the `speech` event may carry `reply: { kind: "intent", intent }` (one of the node's spoken answer ids) or `{ kind: "speak", text }`. The interpreter follows the intent's output only if the node lists it; a `speak` reply is spoken and the node is asked again, which counts against its retries.

## VoiceProvider

```ts
export interface VoiceProvider {
  id: string;                      // local id: "sip", "twilio"; stored as "<pluginId>.<id>"
  label: Text;
  capabilities?: { usesPlatformSpeech?; dtmf?; speechInput?; recording?; sip? };
  config: Versioned<TConfig>;      // schema + version + migrations; secrets with secret()
  placeCall(args: {
    config: unknown;
    request: PlaceCallRequest;     // callId (idempotency key), to, locale, flow, variables
    onEvent: (event: CallEvent) => Promise<void>;
    tts: TtsSynthesizer;
    stt: SpeechTranscriber;        // turn recorded caller audio into text (a provider that records itself)
    assistant: CallResponder;      // decide what a transcript means in an assistant-mode listen node
    flowNodes: FlowNodeRegistry;   // the installed flow node types: hand it to interpretCall
    signal?: AbortSignal;
  }): Promise<void>;
  testConnection?(args: { config: unknown; to: string }): Promise<ConnectionTestOutcome>;  // run by testProviderConnection through runConnectionTest
}
```

Register it from your plugin; registration is buffered, so load order does not matter:

```ts
import { voiceProviderExtensionPoint } from "@checkstack/voice-backend-api";

env.registerInit({
  deps: {},
  init: async () => {
    env.getExtensionPoint(voiceProviderExtensionPoint).register(myProvider);
  },
});
```

Report these events with `onEvent`: `ringing`, `answered`, `no_answer`, `busy`, `failed`, `completed`, `digits` (with `stepId`), `speech` (with `stepId`, `text`, `confidence` and optionally the assistant's `reply`) and `timeout` (with `stepId`, when the prompt got no answer). `callId` makes placement idempotent: placing the same id twice must not dial twice.

A provider that cannot keep a call in one process (Twilio reports from webhooks that land on any pod) does not use `onEvent`. It reports and reads through `voiceProviderHostRef`, a service the voice platform provides (`getCall`, `reportEvent`, `respond`, `resolveConfig`, all scoped to the calling provider and backed by the call record). See the [Twilio provider](/checkstack/developer-guide/backend/voice-twilio-provider/).

Provider ids are qualified by the contributing plugin (`voice-sip.sip`, `voice-twilio.twilio`); the host binds your plugin id and a duplicate throws, naming both plugins. A provider that reports through the provider host passes its QUALIFIED id. A provider declares what it can do in `capabilities` (the platform reads `capabilities.usesPlatformSpeech`, never the id) and its stored settings are a `Versioned` config, so a later shape change is a new version with a migration.

In development and tests the platform registers a `voice.fake` provider whose config scripts the pressed keys (`script: "9,1"`). It never exists when `NODE_ENV` is `production`.

## Text to speech

```ts
export interface TtsEngine {
  id: string;
  label: Text;
  precedence?: number;              // higher wins among available engines
  checkAvailable(): Promise<{ available: true } | { available: false; reason: string }>;
  synthesize(args: { text: string; locale: string; voice?: string }): Promise<TtsResult>;
}
// TtsResult: { audio: Uint8Array (8 kHz mono 16-bit PCM), format: "pcm_s16le_8k", durationMs }
```

The engines come from the speech library (see [Speech providers](/checkstack/developer-guide/backend/speech-providers/)): Flite and espeak-ng run as subprocesses from the data volume (they are downloaded on request, never part of the image), and remote servers use an OpenAI-compatible client. If no engine is installed or configured, `checkAvailable` reports a configuration error that the voice settings and the test call show; nothing crashes. Synthesized prompts are cached keyed by engine, locale, voice and text, so every pod reuses them; a model engine (`chunked`) is spoken in short chunks that stream to the provider (`TtsSynthesizer.synthesizeStream`) and are cached per chunk in shared storage (see [Speech providers](/checkstack/developer-guide/backend/speech-providers/)). `@checkstack/voice-backend-api` exports `resamplePcm16` and `pcm16ToUlaw` for providers that need G.711.

## Speech to text

```ts
export interface SpeechToTextEngine {
  id: string;
  label: Text;
  precedence?: number;              // higher wins among available engines
  checkAvailable(): Promise<{ available: true } | { available: false; reason: string }>;
  transcribe(args: {
    audio: Uint8Array;              // 8 kHz mono 16-bit PCM
    format: "pcm_s16le_8k" | "g711_ulaw_8k";
    locale: string;
    hints?: readonly string[];      // the node's phrases: a vocabulary bias
    signal?: AbortSignal;
  }): Promise<{ text: string; confidence: number }>;
}
```

Contribute an engine with `speechToTextEngineExtensionPoint`. The whisper.cpp engine (the `speech-whisper` plugin) runs **whisper.cpp** (`whisper-cli`, built from the pinned MIT source in the `whisper-build` stage of the `Dockerfile`; the Alpine package is not used because it pulls GPL codecs into the image) as a subprocess with an argument array, the small English model, and the node's phrases as the initial prompt. The audio travels through a private temp directory that is always removed; confidence is the mean token probability.

The model is not part of the image. `plugins/speech-whisper-backend/src/speech-model.ts` pins three English-only models (commit-pinned Hugging Face URLs, sizes and SHA-256): `whisper-small.en` (488 MB, more accurate), `whisper-base.en` (148 MB, about 3 times faster) and `whisper-tiny.en`. They are the **variants** of the `whisper-cpp` library entry: an install holds exactly one (`pinsOf({ entry, variantId })`), the administrator picks it on the whisper.cpp card, and `recommendedVariantOf({ variants, cpuCount })` proposes the first variant whose `minCpuCores` fits (`small.en` from 4 cores up, else `base.en`). `cpuCount` and whisper's thread count come from `effectiveCpuCount()` (exported by `voice-backend-api`), the smaller of the host's cores and the container's CPU quota (cgroup v2 `cpu.max`, or cgroup v1 `cpu.cfs_quota_us` over `cpu.cfs_period_us`, rounded down and never below 1), because `navigator.hardwareConcurrency` ignores `docker run --cpus` and Kubernetes limits. Installing, switching and uninstalling use the speech library procedures (`installSpeechEntry({ entryId, variantId? })`, `uninstallSpeechEntry`), not model-specific RPCs; there is no second model store.

### Where the model lives with several pods

Whisper models use the same state as every library entry (see [Speech providers](/checkstack/developer-guide/backend/speech-providers/)):

- **The decision is shared.** The install row of `whisper-cpp` in `speech_installs` pins the chosen model (URL, SHA-256, size). Uninstalling deletes the row.
- **The file is per pod.** Each pod's reconciler keeps it at `<CHECKSTACK_DATA_DIR>/voice/engines/whisper-cpp/<file>` and reports `ready` in `speech_pod_installs` only when the stamp of the pins is on its volume. `localFile({ entryId })` hands that path to the whisper engine, and only once the file is ready on THIS pod.
- **Shared storage.** With a large-file storage adapter the model is downloaded once, under a database lease, into the `voice-speech` namespace; the other pods pull it from there. An administrator can also upload the file (`PUT /api/voice/speech-upload/<entryId>/<sha256>`), so no pod needs internet access.
- **A shared volume needs no change.** If every pod mounts the same `voice/engines/` directory the stamp is already there and nothing is downloaded twice.

**Upgrade path.** Before the library, the model was chosen in a config row (`speech-model.selected`), kept in `voice/models/` and reported in `speech-pod.<pod>` rows. `library/legacy-whisper.ts` imports that choice as an install row once (`insertInstallIfAbsent`, whichever pod boots first), deletes the old rows, and on every pod re-hashes the old file and moves it into the downloads folder when it matches the pin, so it is not downloaded again. A guard test (`speech-guards.test.ts`) fails when any other file mentions the old store.

### Speech recognition latency

Measured with whisper.cpp 1.9.6 on an Apple M2 Max, CPU only (`-ng`), median of 3 runs after a warm-up, speech synthesized by espeak-ng, the whole `transcribe` call (process start, model load, inference):

| Audio | small.en 1 thread | small.en 2 | small.en 4 | base.en 1 | base.en 2 | base.en 4 |
|---|---|---|---|---|---|---|
| "What is wrong?" (1.3 s) | 8.4 s | 5.0 s | 3.0 s | 2.9 s | 1.7 s | 1.0 s |
| "Yes, I will take it." (1.9 s) | 9.8 s | 5.3 s | 3.2 s | 3.1 s | 1.7 s | 1.1 s |
| a 3.3 s sentence | 11.0 s | 6.2 s | 4.0 s | 3.7 s | 2.1 s | 1.3 s |
| a 6.8 s sentence | 13.3 s | 7.1 s | 4.9 s | 4.5 s | 2.4 s | 1.4 s |

The runtime image (Alpine, whisper.cpp 1.9.3, linux/arm64, CPU quota set with `docker run --cpus`) agrees: `small.en` answers "What is wrong?" and "Yes, I will take it." in 5.2 to 6.4 s with 2 CPUs and 3.6 s with 4; `base.en` in 2.1 s with 2 CPUs. `small.en` meets a 4 to 6 second answer budget only with about 4 free cores, and an M2 core is faster than a typical cloud vCPU. So: **use `base.en` on a server with 1 or 2 cores**, `small.en` with 4 or more, and raise a listen node's `transcribeSeconds` if the server is slow. `base.en` is less accurate on unusual words (the robotic espeak voice turned "yes" into nothing on some runs); the phrase hints and the keys cover that. Re-measure on your hardware with `plugins/speech-whisper-backend/src/whisper-engine.real.test.ts` (it prints the latency of each phrase when `WHISPER_MODEL_PATH` is set).

Providers get speech to text through `placeCall`'s `stt` argument, a `SpeechTranscriber`:

- `available()` is false while no engine is ready (no binary, no model). A provider then answers a `listen` node with keys and never records.
- `transcribe()` never throws. It returns `undefined` when no engine is ready, the pod is busy (at most 2 run at once and 6 wait; the rest are refused at once), the engine fails, or the time budget passes (`timeoutMs`, which the SIP provider sets from the node's `transcribeSeconds`; default 10 seconds, never more than 30). The provider treats that as an answer not understood, and the node's retry limit and no-answer output apply. Transcription runs in the call's worker, never on a request.

A provider that has its own speech recognition (Twilio) does not use `stt`: it reports the text and confidence it got in the `speech` event, and the platform never transcribes it again (a guard test pins that only the speech service calls `transcribe`).

## The call assistant

```ts
export interface CallConversationEngine {
  id: string;
  label: Text;
  isAvailable(args: { connectionId: string | undefined }): Promise<boolean>;
  listConnections(): Promise<ReadonlyArray<{ id: string; label: Text }>>;
  compose(args: CallConversationContext & { instruction: string }): Promise<{ text: string }>;
  respond(
    args: CallConversationContext & {
      transcript: string;
      allowedActions: readonly string[]; // intent ids; any other answer is discarded
      prompt: string; // the question the caller was asked
    },
  ): Promise<{ kind: "action"; action: string } | { kind: "speak"; text: string } | { kind: "none" }>;
}

export interface CallConversationContext {
  connectionId: string | undefined; // the AI connection chosen for calls
  variables: Record<string, string>;
  locale: string;
  maxWords: number;
  calleeUserId: string;
  signal: AbortSignal;
}
```

`ai-backend` contributes the implementation through `callConversationEngineExtensionPoint`; voice never imports AI, and with no engine (or no AI connection chosen, `isAvailable()` false) calls speak fixed texts and read keys and phrases.

**Which AI connection.** The voice setting `assistant-settings` (Settings > Voice calls > Assistant; RPCs `getAssistantSettings`, `setAssistantSettings`, rule `voice.provider.manage`) holds the id of the connection calls use. Nothing is ever picked implicitly: with none chosen, or a chosen one that was deleted, the assistant is off and calls speak their fixed texts. The id travels with every `compose` and `respond` call, and the platform reads it again when a spoken answer arrives, so a change applies to calls in progress.

**Composing.** When a call is placed from the queue, the platform asks `compose` for every assistant-written `say` node at once, each within its node's budget (`budgetSeconds`, default 4 seconds), before the provider is called. A node that fails, times out or comes back empty is left out and the interpreter speaks its fallback. The text is sanitized again by the platform (`sanitizeComposedText`: markup, links and control characters out, cut to `maxWords`). The builder's preview uses the same path through the RPC `previewAssistantText`, held to the node's own budget, and reports whether the fallback would be spoken. It is a read that spends AI tokens per call, so it is declared `operationType: "mutation"` (never cached, refetched or retried like a query).

**Responding.** In an assistant-mode `listen` node the provider records, transcribes, and calls `understandSpeech({ step, text, confidence, responder })`. The cheap phrase matcher runs first; only when it finds nothing, and only in `assistant` mode, the platform's `createCallResponder` asks the engine, under hard limits:

- only an intent the node **offers** (its spoken answers, `offeredIntents`) can be chosen; anything else is dropped. The engine receives the intent ids as its `allowedActions` and answers `{ kind: "action", action }`, which the platform turns into `{ kind: "intent", intent }`;
- a spoken answer is sanitized and cut to 30 words;
- the engine has the node's `assistantSeconds` (default 6), then the node simply asks again; errors never throw;
- the transcript is cut to 500 characters and is untrusted input.

The result goes into the `speech` event as `reply` (`{ kind: "intent", intent }` or `{ kind: "speak", text }`). The interpreter applies it only if the node offers the intent (where it leads comes from the node's edges, not from the reply), and a `speak` reply is spoken before the node asks again, counted against the node's retries. The platform replays the event through the same interpreter, so it reaches the same outcome as the provider. A provider that reports from webhooks calls `voiceProviderHostRef`'s `respond` and puts the reply in its event.

**What the AI side may do** (`core/ai-backend/src/call-assistant/`). It acts as the callee: the principal is built from the callee's live roles, access rules and teams, and every tool call goes through an RPC client bound to that user, so handler-side authorization applies. Only `read` tools whose author opted in are offered: a projected tool declares `callAssistant: true` in its contract `ai` block (read effect only, a type error on a write tool), and a hand-authored read tool sets `callAssistant: true` on the tool. The platform keeps no list of plugin namespaces and no name heuristic, so a third-party plugin's operational read tool can take part the same way; `ai.findTools` opts in too. Mutate and destructive tools never appear, whatever they declare, and the selection is re-checked at execution. The only writes a call can make (acknowledge, decline) are the flow's own action nodes, taken by the interpreter, not by a tool. Tool results reach the model as untrusted data with the platform's usual result shaping and redaction; the spoken text drops credential-shaped strings, links and ids. It uses the AI connection chosen for calls, 4 tool rounds at most, and at most 400 output tokens per model step.

**Spend caps and tool budgets.** A call is metered exactly like a chat turn, for the callee as the principal: before each request `enforceSpendCap` checks the connection's per-user token budget (the same shared-Postgres rolling window the chat uses, so it holds across pods) and refuses when it is used up; every finished model step, also of a run that was cut off by a time budget, is written to the `ai_spend` ledger through `recordSpend`; `enforceToolBudget` (the per-user tool calls per minute, shared with chat and MCP) is checked before the run and before every tool call, and a breach inside a tool call aborts the whole run. In each case no further request is made and the call speaks its fixed text (compose) or asks again (respond). Tool calls are written to the AI audit log under the `automation` transport.

```ts
// ai-backend: contribute the engine
env.getExtensionPoint(callConversationEngineExtensionPoint).register(createCallAssistant({ ... }));
```

## The voice notification strategy

The plugin registers a `voice` notification strategy. A user saves a phone number or SIP address as their channel config. The flow of a call is chosen in this order: the `callFlowId` the notification carries (an on-call escalation level sets it; `NotificationPayload.callFlowId` is an opaque string the strategy passes on as `requestedFlowId`), else the default flow of the person's team, else the global default, else the built-in text. An unknown or deleted `callFlowId` falls through to the defaults. The platform mints an acknowledge handle for every message to the channel; a key mapped to **acknowledge** resolves it through `directAcknowledgeServiceRef` from `@checkstack/notification-backend`, which runs the action as the person called, exactly like a chat button click after the chat account is linked.

Placing a call is a queue job (`voice-place-call`, idempotent on the call id) so it runs on exactly one pod. Call records, the interpreter state and the acknowledge handle live in Postgres, so any pod can handle the next provider event.

A call whose provider never reports an end (a lost webhook, a pod that died mid-call) is closed by a sweep: a once-a-minute queue job (`voice-sweep-stuck-calls`) fails every call still `queued`, `placing`, `ringing` or `answered` that has not changed for 20 minutes with the reason "no result from provider". It goes through the normal event path, so the timeline, the `voice.call.finished` hook and the acknowledge handling behave as for any failed call.

## Lifecycle announcements

Creating, updating or deleting a call flow announces `core.resource.created`, `updated` or `deleted` for `voiceResourceTypes.callFlow`. Making a flow its scope's default also announces `updated` with `changedFields: ["isDefault"]` for the flow that lost the default. The speech library hook is `voice.speech-library.changed` (the old id `voice.speech-library.changed` is still drained).

## Access

`voice.call-flow` is team-scopable: `read`, `operate` (test calls to your own number) and `manage`. Global managers create global flows; a team with a create grant creates flows for its team. Provider credentials need the global `voice.provider.manage` rule.
