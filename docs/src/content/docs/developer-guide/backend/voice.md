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

A flow is a **graph**: `{ nodes, edges, entryNodeId }`. A node has named **output ports**; an edge connects `{ nodeId, port }` to the node that runs next, and there is at most one edge per output. Texts of the built-in node types are `Localized` maps (`{ en: "..." }`) keyed by the flow language (`en` or `de`, the `call_flows.language` column). A call runs in the language of its flow, and validation requires every text in it. Every node may carry an optional canvas `position`; the stored shape is `FlowGraphSchema` in `core/voice-common/src/call-flow.ts`.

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

**Outcome cards are end cards.** `voice.action` is one node type with three variants (Acknowledge, Escalate, Decline) that show as distinct palette cards. It is terminal: its `enter` says the confirmation and ends the call with the outcome (`CallOutcome` is `acknowledge`, `escalate`, `decline`, `timeout` or `hangup`). Behavior is never a setting on a decision card: what `escalate` does lives in the on-call plugin, which reads the outcome from `voice.call.finished` (see the on-call guide), so a plugin that contributes its own end card does the same. One node type with an `action` field (rather than three types) keeps the validator's `recordsOutcome` rule and the editor's variant palette working unchanged; a plugin adds an outcome by contributing a node type of its own. Migration `0009_outcome_cards_terminal` folded what followed an outcome card (fixed Say cards, then a Hang up) into its `confirm` and dropped the `done` edge.

**Ports are data.** A node type declares its ports as `PortDeclaration`s (`fixed` or `list`, see `flow-node-type.ts`) derived from the node's own configuration, for example "one port per item of `intents`, named `intent:{id}`, labeled `Says: {label}`". Data (not a function) is what lets the server-side validator and the editor in the browser compute the very same ports from `resolvePorts` / `outputPortsOf({ node, catalog })`. An output with no edge is an `unconnected-output` error: a call ends only at a `voice.hangup` node.

**The catalog.** The backend serves every registered node type as a `FlowNodeTypeInfo` (`listFlowNodeTypes`): label and description resolved to strings, icon, category, ports, the JSON Schema of its configuration, the configuration of a new node, its variants (the palette shows "Acknowledge" and "Decline" as two variants of `voice.action`), and flags the validator needs (`asksCaller`, `recordsOutcome`, `textFields`). The pure functions of `voice-common` (`validateCallFlow`, `newFlowNode`, `outlineOrder`, ...) take a `FlowNodeCatalog` built from it, so a plugin's node type is validated and edited like a built-in one.

**Validation.** `validateFlowGraph({ graph, nodes })` (backend, async) parses every node's configuration with its node type's `Versioned` schema (migrating a node saved at an older `configVersion`), runs the type's own `validate`, then the shared structure checks of `validateCallFlow({ graph, catalog, configIssues })`. The backend runs it on save and returns the graph **normalized**: every node migrated to its type's current version and defaulted by its schema. The editor runs the structure checks locally and asks `validateFlow` (debounced) for the configuration checks, because a plugin's zod schema cannot travel to the browser. Every issue is `{ severity, code, message, nodeId?, port? }` so the editor can pin it on the node and output. The codes are listed in `FLOW_ISSUE_CODES`: `schema`, `node-config`, `unknown-node-type`, `duplicate-node-id`, `missing-entry`, `edge-source-not-found`, `edge-port-invalid`, `duplicate-edge`, `edge-target-not-found`, `unconnected-output`, `unreachable-node`, `loop-without-limit`, `no-acknowledge`, `unknown-variable`, `unbalanced-braces`, `missing-fallback`, `missing-english`. Connections are checked even while a text is still missing, so a new node shows all its problems at once. A node whose type is no longer installed (its plugin was uninstalled) is reported as `unknown-node-type` and kept exactly as stored: reading, saving and previewing a flow never drops it.

**Loops.** A graph may loop, but every loop must pass through a node that asks the caller (`asksCaller: true`; `voice.keypress` and `voice.listen`). Such a node declares a retry limit (`maxVisits` of its `wait` step) and the interpreter counts every entry into it (whatever edge led there): past it the call ends as a `timeout`. `loop-without-limit` rejects a cycle made only of nodes that never ask the caller, which would run forever.

The AI parts of a call have time budgets a flow can set, with platform defaults (compiled into every node, so a provider never guesses): `budgetSeconds` of an assistant-written `voice.say` node (default 4, at most 15), and `transcribeSeconds` (default 10, at most 30) and `assistantSeconds` (default 12, at most 20) of a `voice.listen` node. Past a budget the fallback text is spoken, the answer counts as not heard, or the call says it cannot answer; a call never waits longer. Twilio with the thinking sound off has one tighter limit: the assistant gets at most 10 seconds inside the webhook, because Twilio ends a call whose webhook takes 15. See [Speech recognition latency](/checkstack/developer-guide/internals/speech-providers/#speech-recognition-latency).

`compileCallFlow({ flow, locale, variables, nodes })` (async) compiles every node with its node type: the locale is resolved (falling back to `en`), `{{variables}}` are rendered (values are sanitized for speech), each node's edges are folded into `routes` (port to node id) and the result is the `CompiledCallFlow` a provider receives (`{ flowId, locale, messages, entryNodeId, nodes }`). A compiled node is `{ id, type, routes, compose?, ...the node type's compiled fields }`. It throws a `FlowCompileError` naming the node when its type is not installed or its configuration does not parse. The stored flow lives in `call_flows.graph` (a `jsonb` column); the compiled flow of a placed call in `call_records.compiled_flow`.

`graph.ts` holds the pure edits both editors share (`connect`, `disconnect`, `removeNode`, `replaceNode`, `outlineOrder`, `autoLayout`, `freePosition`): deleting a node removes its edges, changing a node's keys or spoken answers prunes the edges of outputs it lost.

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
- Speech takes `intent:<id>` of the matched spoken answer (`matchSpeech`, a pure whole-word phrase matcher that ignores low-confidence transcripts), or says "Sorry, I didn't catch that." and takes `not-understood`.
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

A new node starts from `defaultConfig` (plus `configVersion` when your schema is above version 1) and may be incomplete while it is edited; the backend validates it on save. Test a node type end to end: register it on a registry with `flowNodeTypeExtensionFor`, validate, compile and interpret a flow that uses it, and check the migration from an older `configVersion`.

## The call flow editor

`core/voice-frontend/src/flow-editor/` edits the graph. Both layouts call the same pure functions (`flow-editor.logic.ts`, `graph.ts`), so they cannot disagree about what a change means.

| Layout | Shown at | What it is |
|---|---|---|
| Canvas | 768px and wider | `@xyflow/react` canvas (`FlowCanvas`, `FlowNodeCard`) with the node inspector beside it (`NodeInspector`) and a palette to add nodes, made from the node types the backend serves |
| Outline | below 768px | A card per node in flow order (`outlineOrder`), a picker per output (`DestinationPicker`) and the inspector in a bottom `Sheet` (`side="bottom"`); a read-only pinch-zoom overview behind a toggle |

Connecting never needs a drag. Drag is one input; **tap to connect** is another: `tapPort` selects an output, `tapNode` connects it to the node activated next (`tapHangup` adds a Hang up node there), and the picker (`applyDestination`) is the third. The canvas nodes and edges are derived from the graph (`toCanvasNodes`, `toCanvasEdges`); a drag, a connection or a delete is written back as a graph edit. Each output is a labeled button (`aria-label` "Press 1 of Ask for a key: goes to Acknowledge. Select to choose what happens next.") with its own drag handle, so everything is reachable by keyboard. `usePerformance().isLowPower` removes the minimap and the animated edges.

The editor knows no node type by name: palette, icons, ports, summaries and the inspector come from the catalog (`listFlowNodeTypes`) and from the editors plugins contributed to `FlowNodeEditorSlot`; a node type without an editor gets the generic form. The editors of the six built-in node types (`flow-editor/builtin-editors.tsx`) register in that slot like any plugin's.

Problems come from `validateCallFlow` (structure, instantly) and the backend's `validateFlow` (each node's own configuration, debounced), and the script preview from `previewFlow`. They are shown on the node and the exact output, in the problem list (which focuses the node) and in the save bar; the page blocks Save while any exists.

## Acknowledging on spoken words

The interpreter guards every spoken answer that is about to take an alert, on every provider. It looks at what the steps behind the chosen port do (their outcome, never their node type, also through `say` or `pause` steps), and lets it through only when the words carry it (`judgeTaking` in `@checkstack/voice-common`, judged on the whole turn and on its latest part):

- **supported** (a commitment or a phrase of the intent with nothing else of weight, or a plain yes that is one of the phrases): the call goes on to the outcome;
- **unclear**: the call says the `confirmAcknowledge` message and listens. `InterpreterState.confirming` holds the open question (stored with the call; absent in older states) and only a plain yes (`isPlainYes`) to the next turn takes the port. It asks at most twice per call and uses up no retry;
- **refused** (negation, indifference, handing it on): the call says `stillOpen` and asks the step again;
- **hang-up**: the call says goodbye and ends with `hangup`.

Keys are never guarded. A new call language needs its words in `spoken-intent.ts`, or it does not compile.

## Assistant decisions

In an assistant-mode `listen` node the `speech` event may carry `reply: { kind: "intent", intent }` (one of the node's spoken answer ids) or `{ kind: "speak", text, notUnderstood? }`, `{ kind: "end", text? }` (hang up, see [The call assistant](#the-call-assistant)) or `{ kind: "unanswered", reason }`. The reason is `budget`, `connection` or why the assistant's reply could not be used (`ASSISTANT_NONE_REASONS` in `@checkstack/voice-common`: `not-understood`, `empty`, `unusable`, `claimed-change`, `refused`, `action-not-offered`, `cut-off`; `nothing-usable` when it says no more, as on older call records). The interpreter follows the intent's output only if the node lists it. A `speak` reply is spoken. The short follow-up sentence follows only the first answer of a call (`InterpreterState.followedUp`); later turns listen with an empty prompt. Up to `MAX_SPOKEN_ANSWERS` (30) answers per node do not count as retries, and `CALL_DEADLINE_MS` (15 minutes) bounds the whole call. `unanswered` says "did not understand" for `not-understood` and "something went wrong" for everything else, alternating the sentence with the number of failures in a row (`InterpreterState.unanswered`), and leaves through `not-understood` only when the retries are used up. All sentences are per language in `flow-compile.ts`.

A flow node type gets the same behavior from its `onEvent` result `ask-again`: `prompt` replaces the node's prompt for this repeat, `answered: true` does not count it, and `exhausted: { port, commands }` leaves through a port instead of ending the call as a timeout.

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
  testConnection?(args: { config: unknown; to: string }): Promise<PhoneConnectionTestOutcome>;  // run by testProviderConnection, and on a schedule with an empty `to`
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

A provider that cannot keep a call in one process (Twilio reports from webhooks that land on any pod) does not use `onEvent`. It reports and reads through `voiceProviderHostRef`, a service the voice platform provides (`getCall`, `reportEvent`, `respond`, `resolveConfig`, all scoped to the calling provider and backed by the call record). See the [Twilio provider](/checkstack/developer-guide/internals/voice-twilio-provider/).

Provider ids are qualified by the contributing plugin (`voice-sip.sip`, `voice-twilio.twilio`); the host binds your plugin id and a duplicate throws, naming both plugins. A provider that reports through the provider host passes its QUALIFIED id. A provider declares what it can do in `capabilities` (the platform reads `capabilities.usesPlatformSpeech`, never the id) and its stored settings are a `Versioned` config, so a later shape change is a new version with a migration.

In development and tests the platform registers a `voice.fake` provider whose config scripts the pressed keys (`script: "9,1"`). It never exists when `NODE_ENV` is `production`.

## Say whose side a failure is on

A `failed` event carries a required `failure`, and so does a connection check that did not pass. The platform uses it to open and close the **Phone calls are not working** problem.

```ts
type CallFailure =
  | { cause: "provider"; stage: "setup" | "reach" | "sign-in" | "call"; message: string }
  | { cause: "callee"; message: string }
  | { cause: "unknown"; message: string };

type PhoneConnectionTestOutcome = ConnectionTestOutcome &
  ({ ok: true; checked: "setup" | "reach" | "sign-in" | "call" } | { ok: false; failure: CallFailure });

await onEvent({
  type: "failed",
  callId: request.callId,
  at: new Date().toISOString(),
  failure: { cause: "callee", message: "The number does not exist." },
});
```

- `provider`: the provider or its settings are broken, so no call can get through (unreachable, sign-in rejected, account disabled, unusable settings). The problem opens at once.
- `callee`: about the person called (busy, declined, invalid or unreachable number). It never opens a problem, and it shows that the provider works.
- `unknown`: a refusal that may be about one destination (SIP 403, a geo restriction). The problem opens only after 2 different destinations or 3 different alerts fail this way without a call that worked in between.

The `stage` also decides redials: after `setup` or `sign-in` the number is not dialed again for that alert, after `reach` it is dialed once more, and every other failure keeps the usual three attempts. A check that was only ignored (a SIP trunk that neither registers nor answers OPTIONS) is `unknown`, so it opens nothing on its own.

The `voice.call.finished` hook carries `answered`, so a consumer can tell a call that dropped from one that reached nobody.

`message` is one plain sentence without secrets. It is shown on the alert's timeline and on the problem page.

`checked` says how far the check got. A passed check closes the problem only when it got at least as far as the failure: a check that only saw the server answer does not close a rejected sign-in.

The platform calls `testConnection` with `to: ""` every five minutes on one server. It must place no call, respect the provider's sign-in limits and answer with an outcome instead of throwing. A failed check is repeated after 30 seconds before the problem opens. After a rejected sign-in the checks wait 5, 15 and then 60 minutes; saving the settings checks again at once. A provider without `testConnection` is judged by its calls only.

The phone channel never carries the problem's own notifications (`NotificationStrategy.acceptsAlertType`), so a broken provider is never announced by a call through it.

## Text to speech

A provider without its own speech receives a `TtsSynthesizer`, and a plugin can contribute an engine. [Speech providers](/checkstack/developer-guide/backend/speech-providers/) has the full contract of an engine and of its entry in the speech library.

The engines come from the speech library (see [Speech providers](/checkstack/developer-guide/backend/speech-providers/)): Flite and espeak-ng run as subprocesses from the data volume (they are downloaded on request, never part of the image), and remote servers use an OpenAI-compatible client. If no engine is installed or configured, `checkAvailable` reports a configuration error that the voice settings and the test call show; nothing crashes. Synthesized prompts are cached keyed by engine, locale, voice and text, so every pod reuses them; a model engine (`chunked`) is spoken in short chunks that stream to the provider (`TtsSynthesizer.synthesizeStream`) and are cached per chunk in shared storage (see [Speech providers](/checkstack/developer-guide/backend/speech-providers/)). `@checkstack/voice-backend-api` exports `resamplePcm16`; the G.711 codecs live in the SIP provider.

### Speech prepared ahead of a call

For a provider with `usesPlatformSpeech`, the platform passes a synthesizer of that one call, created with `createCallSpeech` from `@checkstack/voice-backend-api`:

```ts
const tts = createCallSpeech({ tts: platformTts, flow, nodes, locale, signal, rewrites });
```

- It starts producing everything the flow can say as soon as it is created: first what is said up to the first question, then what can follow each answer. A pod prepares one sentence at a time.
- `await tts.prepared()` resolves with `true` once all of it is there, or with `false` after 15 seconds. The platform waits for it before it calls `placeCall`, so your provider does not have to.
- Fixed chunks come from the stored clips: they are produced once and reused by every call until the text, the voice or a pronunciation changes.
- A sentence a caller hears or waits for has priority. It starts at once, and nothing is prepared on the pod while it is produced. A preparation already running pauses before its next chunk. The first words of a new call go before other waiting preparations.
- When the first sentence is not ready 300 ms after it is asked for, `synthesizeStream` first yields a fixed line (English and German, prerendered), or a short tone.
- `rewrites` replaces a fallback text with the assistant's text once that is written.
- Aborting `signal` stops further production.

A provider only has to call `synthesizeStream` for what it speaks and to play the pieces as they arrive.

### Test that your provider does not start with silence

`@checkstack/voice-backend-api/testing` exports `assertSpeaksAfterPickup`. It hands your provider the synthesizer of a call over a slow voice and fails when the callee hears nothing for more than two seconds after answering. A short pause before the first words is fine; waiting for speech to be synthesized is not. You supply the phone side, for example a fake trunk:

```ts
import { assertSpeaksAfterPickup } from "@checkstack/voice-backend-api/testing";

await assertSpeaksAfterPickup({
  call: async ({ request, tts, flowNodes, pickedUp, heard }) => {
    // Call pickedUp() when your fake answers and heard() at the first audio
    // that is not silence, then end the call.
    await provider.placeCall({ config, request, tts, flowNodes, onEvent, stt, assistant });
  },
});
```

Every provider in this repository with `usesPlatformSpeech` must run it (`scripts/voice-provider-silence.test.ts`).

## Speech to text

Contribute an engine with `speechToTextEngineExtensionPoint`; [Speech providers](/checkstack/developer-guide/backend/speech-providers/) has the full contract.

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
      history: readonly CallHistoryEntry[]; // what was said on this call, from the call record
    },
  ): Promise<
    | { kind: "action"; action: string }
    | { kind: "speak"; text: string; notUnderstood?: boolean }
    | { kind: "end"; text?: string } // hang up; acknowledges nothing
    | { kind: "none"; reason?: CallNoAnswerReason }
  >;
  // Optional: read ahead while the call rings. No model request.
  prepare?(args: {
    callId: string;
    calleeUserId: string;
    variables: Record<string, string>;
    facts?: { system?: string; problem?: string };
    signal: AbortSignal;
  }): Promise<void>;
}

export interface CallConversationContext {
  connectionId: string | undefined; // the AI connection chosen for calls
  variables: Record<string, string>;
  locale: string;
  maxWords: number;
  calleeUserId: string;
  signal: AbortSignal;
  callId?: string; // absent when a conversation is only tried out
  facts?: { system?: string; problem?: string }; // ids, for lookups only
  timeZone?: string; // the callee's IANA zone, absent when unknown
  observe?: (read: () => AssistantDetails) => void; // what the turn did so far
}
```

`ai-backend` contributes the implementation through `callConversationEngineExtensionPoint`; voice never imports AI, and with no engine (or no AI connection chosen, `isAvailable()` false) calls speak fixed texts and read keys and phrases.

**Which AI connection.** The voice setting `assistant-settings` (Settings > Voice calls > Assistant; RPCs `getAssistantSettings`, `setAssistantSettings`, rule `voice.provider.manage`) holds the id of the connection calls use. Nothing is ever picked implicitly: with none chosen, or a chosen one that was deleted, the assistant is off and calls speak their fixed texts. The id travels with every `compose` and `respond` call, and the platform reads it again when a spoken answer arrives, so a change applies to calls in progress.

**Composing.** When a call is placed from the queue, the platform asks `compose` for every assistant-written `say` node at once, each within its node's budget (`budgetSeconds`, default 4 seconds). For a provider with `usesPlatformSpeech` the call's other speech is prepared meanwhile; the phone is dialed once the texts are written and spoken, or 15 seconds after they are written. For other providers it finishes before the provider is called. A node that fails, times out or comes back empty is left out and the interpreter speaks its fallback. The text is sanitized again by the platform (`sanitizeComposedText`: markup, links and control characters out, cut to `maxWords`). The builder's preview uses the same path through the RPC `previewAssistantText`, in the flow's `language`, held to the node's own budget, and reports whether the fallback would be spoken. It is a read that spends AI tokens per call, so it is declared `operationType: "mutation"` (never cached, refetched or retried like a query).

**Responding.** In an assistant-mode `listen` node the provider records, transcribes, and calls `understandSpeech({ step, text, confidence, responder })`. The cheap phrase matcher runs first; only when it finds nothing, and only in `assistant` mode, the platform's `createCallResponder` asks the engine, under hard limits:

- only an intent the node **offers** (its spoken answers, `offeredIntents`) can be chosen; anything else is dropped. The engine receives the intent ids as its `allowedActions` and answers `{ kind: "action", action }`, which the platform turns into `{ kind: "intent", intent }`;
- a spoken answer is sanitized and cut to 45 words;
- the engine has the node's `assistantSeconds` (default 12); past it, on an error or without a usable answer the reply is `unanswered` with the reason. It never throws;
- the engine gets `history`: the spoken texts, earlier questions and answers of this call (`InterpreterState.history`, kept on the call record so any pod reads the same), bounded and untrusted;
- the transcript is cut to 500 characters and is untrusted input.

The result goes into the `speech` event as `reply` (`{ kind: "intent", intent }`, `{ kind: "speak", text }` or `{ kind: "end", text? }`). The interpreter applies it only if the node offers the intent (where it leads comes from the node's edges, not from the reply), and a `speak` reply is spoken before the node asks its follow-up. The platform replays the event through the same interpreter, so it reaches the same outcome as the provider. A provider that reports from webhooks calls `voiceProviderHostRef`'s `respond` and puts the reply in its event.

**What the AI side may do** (`core/ai-backend/src/call-assistant/`). It acts as the callee: the principal is built from the callee's live roles, access rules and teams, and every tool call goes through an RPC client bound to that user, so handler-side authorization applies. Only `read` tools whose author opted in are offered: a projected tool declares `callAssistant: true` in its contract `ai` block (read effect only, a type error on a write tool), and a hand-authored read tool sets `callAssistant: true` on the tool. The platform keeps no list of plugin namespaces and no name heuristic, so a third-party plugin's operational read tool can take part the same way; `ai.findTools` opts in too. Mutate and destructive tools never appear, whatever they declare, and the selection is re-checked at execution. The only writes a call can make (acknowledge, decline) are the flow's own action nodes, taken by the interpreter, not by a tool. Tool results reach the model as untrusted data with the platform's usual result shaping and redaction; the spoken text drops credential-shaped strings, links and ids. The last step has only the answer tool and must call it, so a run ends in an answer. It uses the AI connection chosen for calls, two rounds of lookups at most before the step that must answer (`CALL_ASSISTANT_MAX_STEPS`, 3), and at most 1500 output tokens per model step (a model that thinks first spends its thinking from the same budget).

**How the model answers.** It calls a terminal tool, `give_answer`, with a zod schema: for `respond` a `kind` (`action`, `speak`, `end` or `unclear`), the `action` (an enum of the step's own actions) and the `text`; for `compose` the `text`. The tool has no `execute`, so it is not a Checkstack tool, costs no tool budget, is in no registry (chat and MCP never see it) and ends the loop. Text written beside it, such as the model's thinking, is never spoken or read as a decision. For servers and models that do not do this:

1. A run that ends without the tool but with a strict `ACTION <id>` or `SAY <words>` line is read from that line.
2. Otherwise ONE more request is made with only the answer tool and a required tool choice, under the same abort signal and spend cap, and its tokens are recorded too. When the server rejects the last step of the first run (HTTP 400 or 422), this request leaves the tool choice to the model.
3. If that gives nothing either, plain prose is spoken only when it is not narration (talk about "the person", "the caller", the call data) and not clearly in another language. A composed text that fails this is empty, so the author's fallback is spoken.

A reply that is filtered by the provider or cut off at the token limit is never read out as prose. Each way of giving nothing has its own reason, written to the call's timeline; the log adds the finish reason, the number of model steps and the lookup tools used, never what the model wrote.

**No hidden reasoning.** A person is waiting, so every request of a call (`respond`, `compose` and the extra request) sends `reasoning_effort: "none"`. The chat assistant is not affected. A server that rejects a request (HTTP 400 or 422) is asked with less, at most four requests in all:

- a message naming the tool choice leaves the tool choice to the model (`tool_choice: "auto"`);
- a message naming reasoning or effort asks for `"minimal"`, then leaves the field out;
- any other message leaves the field out, then the required tool choice.

What the server accepted is kept for 24 hours per connection and model in the shared platform cache, so a rejection costs one call and not every turn. When the server reports reasoning tokens, the turn details show them.

**Ending the call.** `end` says the goodbye (or the built-in "Goodbye.") and hangs up with the outcome `hangup`, exactly as if the person had hung up: nothing is acknowledged, the escalation goes on, and the call says that the alert stays open. A request to hang up (`asksToHangUp`, one rule per language: "please just hang up", "end the call", the German separable verb in "legen Sie doch wieder auf") or a plain goodbye is handled without a model request, unless it is negated, said together with a phrase of the step, or also says that the person takes the alert. A `speak` reply that takes leave ends the call only when the person's words asked for that; otherwise the goodbye sentence is left out.

**Unclear words.** An `unclear` answer with a usable `text` is said (`notUnderstood` on the reply) and still counts as not understood towards the step's retries.

**Follow-up question.** A spoken answer that ends with a question already asks the person to speak, so the platform adds no "Anything else?" to that turn, and it does not count as given.

**Turn details.** The engine hands `observe` a reader of `AssistantDetails` (`@checkstack/voice-common`): connection and model, each request (time, tokens, finish reason, error with HTTP status, text and answer arguments), each tool call, the dropping rules with the matched words and a `problem`. The platform reads it also when the time limit cuts the turn off, so it shows what was still running. Fields and lists are capped, credentials are redacted (`redactCredentials`, plus the connection's own key), and a call record keeps at most 120,000 characters of details, dropping the oldest model texts first. It is stored in the record's `timeline` JSON (optional field, no migration), returned by `getCall` to the person called only, and pruned with the record. The server log gets codes and the redacted provider message, never the transcript or model text. The strings are untrusted model and provider output: render them as plain text.

**Core tools on a call.** A read tool with `callAssistantFirst: true` next to `callAssistant: true` is loaded from the first step, without `ai.findTools`. The catalog, problems and on-call reads that answer the usual questions of a call set it.

### Reading ahead of the model

Before the first model request of a `respond` turn, the engine runs the read tools that nearly every question needs and puts their results into the request, wrapped as untrusted data. Most questions then take one model request. A tool says which call fact fills which input in its `ai` metadata, so the platform names no domain plugin:

```ts
ai: {
  label: "Get system situation",
  effect: "read",
  description: "...",
  callAssistant: true,
  callAssistantFacts: { systemId: "system" }, // input name -> fact ("system" | "problem")
}
```

The reads run in parallel as the callee, with the tool budget, the audit log and the turn details of any lookup (marked "read before the answer"). A turn waits 1.5 seconds for all of them together. A read that is refused or fails is left out and stays available as a tool. A read that is late is left out of the request but keeps running: when the model asks for the same tool with the same input in that turn it gets that same read, and the result is stored for the next turn. At most 4 tools are read ahead, each cut to 4,000 characters. A composed text reads nothing ahead.

**Where the ids come from.** The system is the notification's `*.system` subject. The problem is a `references` entry of kind `problems.problem`, which the sender sets on `notifyFollowers` or `notifyUsers` (`problemReference` from `@checkstack/problems-common`). References are never shown to anybody. The voice strategy stores the ids in the call record's `context` column, so any pod and every redial has them. An id the model repeats is removed from what is spoken.

When an id is unknown (trying a conversation, a sender without ids), a tool that declares `callAssistantNameLookup` finds it by name: the system from the `system.name` variable, the problem from `problem.title` among the problems that are not over. Only exactly one case-insensitive exact match counts.

**Read ahead when the call starts.** When a call with an assistant-mode step is dialed, and again when it is answered, the platform calls the engine's optional `prepare`, so the first question finds the reads done. It makes no model request and is never awaited by the call.

**Reuse within a call.** For 60 seconds the next turn of the same call reuses what was read, from the shared platform cache, keyed by call, callee and tool. Two people never share an entry. A read still under way is shared within one pod only; with a per-pod cache another pod reads again, which is slower and just as correct.

### Times and time zones

The model never converts a time or works out a day. Every request says what time it is, which day is today and which was yesterday, and every RFC 3339 instant in the call data, the history and a lookup result (also inside a longer text) gets its age and, with a known zone, the local time with its day ("today", "yesterday", or weekday and date):

```text
2026-12-31T10:51:38Z (about 2 hours ago, 11:51 today local time)
```

The callee's zone is the first of: the **Time zone** of their phone channel, a delivery schedule they saved (`notification.getSavedTimeZone`, service only), the zone of the alert's on-call schedule (`timeZone` on `notifyUsers`), the server's zone when it is not UTC. With none, the assistant names no clock time, except that it gives the UTC time as UTC when asked.

**Trying it without a call.** `voice.tryConversation` runs one turn of a `listen` step over a state the request carries: phrase matcher, responder and interpreter as on a call, as the caller. It stores nothing. It needs `voice.call-flow.operate`, and one turn per person runs at a time on a pod.

**Rules for a language.** The rules, the good and bad examples and the words that tell a language apart are one entry per language in `call-assistant/languages.ts`.

**Spend caps and tool budgets.** A call is metered exactly like a chat turn, for the callee as the principal: before each run, and again before the extra request, `enforceSpendCap` checks the connection's per-user token budget (the same shared-Postgres rolling window the chat uses, so it holds across pods) and refuses when it is used up; every finished model step, also of a run that was cut off by a time budget, is written to the `ai_spend` ledger through `recordSpend`; `enforceToolBudget` (the per-user tool calls per minute, shared with chat and MCP) is checked before the run and before every tool call, and a breach inside a tool call aborts the whole run. In each case no further request is made and the call speaks its fixed text (compose) or asks again (respond). Tool calls are written to the AI audit log under the `automation` transport.

```ts
// ai-backend: contribute the engine
env.getExtensionPoint(callConversationEngineExtensionPoint).register(createCallAssistant({ ... }));
```

## Timing on the line

**After the pick-up.** A phone needs about a second to open its audio path. The SIP provider starts speaking 1.2 seconds after the answer (`ANSWER_PAUSE_MS`), waits while the callee is speaking until they are quiet for 500 ms, and never longer than 3 seconds (`ANSWER_PAUSE_MAX_MS`). The Twilio provider puts `<Pause length="1"/>` first in the TwiML of an answered call: TwiML pauses take whole seconds and cannot wait for a greeting.

**The thinking sound on SIP.** It starts at the earliest 600 ms after the answer was recorded, plays for at least 400 ms once started, and fades out over 200 ms.

**Short phrases on SIP.** `scheduleFillers` (`waiting-phrases.ts`) starts counting when the assistant is asked, never while only the recognition runs. `Thinking.interject` fades the sound, plays the phrase, leaves `FILLER_PAUSE_MS` and resumes the sound from its start; `stop` waits for a phrase that has started, a key or the hang-up cuts it.

**Pacing.** Phone audio is one packet every 20 ms. A SIP call therefore sends from a thread of its own (`rtp/pacer-worker.ts`), which also owns the UDP socket, so a busy main thread does not delay a packet. After a stall of more than 100 ms the missed time is skipped: the RTP timestamp stays in step with real time and the next packet carries the marker bit. The built-in natural voices run their models on a thread of their own as well. An engine you contribute must not block the main thread while it synthesizes: every call in progress and the rest of the server share it.

## The thinking sound

`await thinkingSoundPcm()` (`@checkstack/voice-common`) is one 4 second cycle of 8 kHz PCM, `shortenedPcm` cuts a shorter clip that fades out, and `phoneWav` wraps it as a WAV file. A provider that plays audio itself gets it as `PlaceCallArgs.thinkingSound` (absent when the setting `voice.call-sounds` is off). Start it `THINKING_DELAY_MS` after the caller stopped talking, loop it, fade it out when the first piece of the reply is ready, and let keys and the hang-up end it. Give a reply that is nearly ready no sound, and do not cut a sound that has only just started: both are heard as a glitch. It is never part of the audio you listen to. A provider that reports from webhooks asks `voiceProviderHostRef.thinkingSound()`.

Recognition hints: `recognitionHints({ phrases, variables, spoken })` (`@checkstack/voice-backend-api`) puts the call's names first, then the step's phrases, then distinctive words of what was just spoken.

## The short phrases

A provider that hears the audio itself keeps a turn from staying open: from the end of the person's first words, holding, joining and asking again take at most `TURN_LIMIT_MS`, a recording made while the answer is worked out at most `CONTINUATION_MAX_MS`, and voice much quieter than the person's own (`CALLER_LEVEL_DROP_DB` in the SIP provider) neither ends up in the answer nor interrupts. `noisyLineText({ locale, keys, unanswered })` is what the interpreter says instead of asking openly after the second answer in a row that was not understood, when the step offers keys whose steps end the call with a known outcome; a node type marks such a failure with `misheard: true` on its `ask-again` result. Report `ringing` and `answered` as they happen and in that order, without making the call wait for them.

`PlaceCallArgs.fillers` holds the phrases of the call's language (`first` and `longer`), or is absent when the setting is off or the language has none. Where the platform speaks, each phrase carries its complete `audio` and only those that were ready when the call was dialed are listed. A provider that speaks itself gets the `text`; one that reports from webhooks asks `voiceProviderHostRef.fillerPhrases()`. Say one only when the assistant was asked and no reply is there `FILLER_AFTER_MS` after the caller stopped talking, never cut it off for the reply, and say at most one more `LONGER_FILLER_AFTER_MS` later. `fillerAt({ phrases, callId, said })` picks without repeating and the same on every pod. Ignoring the field is fine.

```ts
const phrase = fillerAt({ phrases: fillers.first, callId, said: saidSoFar });
if (phrase?.audio) await play(phrase.audio);
```

The phrases are prepared with the other fixed texts (`builtInTexts`), so a changed voice, speed, engine or pronunciation renders them again.

## Turns and interruptions

The rules are pure functions in `voice-common` (`turn-taking.ts`): `judgeHeard` (nothing, echo, backchannel or speech), `endsUnfinished`, `heardText` and their timing constants. A provider that plays audio itself applies them.

On SIP, `ear.ts` overhears the caller while something else goes on, `turn.ts` (`awaitReply`) owns the wait from the end of the caller's words to the first word of the answer, and `barge-in.ts` says interruptible speech. A turn is reported with ONE `speech` event, only when it is over:

```ts
{
  type: "speech",
  text,        // everything said in the turn, in order
  matchText,   // the latest part: phrases match against it
  turn: { continued, stoppedRequests, falseInterruptions, bargeInOff, cutOff },
}
```

`CallResponder.respond` takes a `signal`. It is aborted when the caller goes on, which stops the model request and every further lookup. `cutOff` shortens the history to what the caller heard (`CallHistoryEntry.interrupted`). `PlaceCallArgs.bargeIn` carries the **Let callers interrupt** setting; a provider that ignores it stays correct.

> [!IMPORTANT]
> Never act on the echo of the call's own words. Run `judgeHeard` with everything the call said lately over every utterance heard while, or right after, it talked. `echo.test.ts` proves it on a looped-back RTP stream.

## The voice notification strategy

The plugin registers a `voice` notification strategy. A user saves a phone number or SIP address, and optionally a time zone, as their channel config. The form fills an empty time zone with the browser's (`field.timeZone` from `@checkstack/common`). The flow of a call is chosen in this order: the `callFlowId` the notification carries (an on-call escalation level sets it; `NotificationPayload.callFlowId` is an opaque string the strategy passes on as `requestedFlowId`), else the default flow of the responsible team (`NotificationPayload.teamId`, set by the plugin that sends the notification), else the global default, else the built-in text. An unknown or deleted `callFlowId` falls through to the defaults. The platform mints an acknowledge handle for every message to the channel; a key mapped to **acknowledge** resolves it through `directAcknowledgeServiceRef` from `@checkstack/notification-backend-api`, which runs the action as the person called, exactly like a chat button click after the chat account is linked.

A provider's `onEvent` (and `voiceProviderHostRef.reportEvent`) rejects when an answer could not be stored, including when the acknowledgement it asks for failed. Report a callee's answer with `reportAnswer`, and never speak the confirmation when it returns `false`:

```ts
const stored = await reportAnswer({ report: () => onEvent(event) });
if (!stored) await say(ANSWER_NOT_RECORDED_TEXT);
```

Finished call records are deleted after the call history retention (90 days by default) by the hourly `voice-prune-call-records` job, in batches.

Placing a call is a queue job (`voice-place-call`, idempotent on the call id) so it runs on exactly one pod. Call records, the interpreter state and the acknowledge handle live in Postgres, so any pod can handle the next provider event.

Which waiting call is placed next is decided on the call records (`call-queue.ts`), under a database lock per number:

- A number has one call at a time. A job that finds the number busy ends at once, so it holds no worker; the end of the running call queues the next one.
- Calls waiting for the same person are combined: the most important one is placed (`problem.severity`, then the oldest), the others point at it (`covered_by`) and end with it. A redial is a call record of its own (`attempt`), placed up to two more times after `busy` or `failed`.
- When a call ends without an answer and is not placed again, each alert it covered goes by its own age and its own attempts: the most urgent one that may still be placed takes over (`covered_by` is cleared), the others are covered by it.
- A call older than 15 minutes fails instead of ringing, and one whose alert is no longer open (`DirectAcknowledgeService.isStillNeeded`) is skipped. An alert it covered takes its place.

The `voice` strategy answers `pending`, and `voice.call.finished` carries the result: `status`, `detail` (why nobody was reached) and `willRetry`. A skipped call reports the status `not_needed` (`CALL_NOT_NEEDED`). It is emitted in the transaction that ends the call. The platform's own listener reports it to the notification delivery log.

A call whose provider never reports an end (a lost webhook, a pod that died mid-call) is closed by a sweep: a once-a-minute queue job (`voice-sweep-stuck-calls`) fails every call still `queued`, `placing`, `ringing` or `answered` that has not changed for 20 minutes with the reason "no result from provider". It also queues waiting calls whose job was lost. It goes through the normal event path, so the timeline, the `voice.call.finished` hook and the acknowledge handling behave as for any failed call.

## Lifecycle announcements

Creating, updating or deleting a call flow announces `core.resource.created`, `updated` or `deleted` for `voiceResourceTypes.callFlow`. Making a flow its scope's default also announces `updated` with `changedFields: ["isDefault"]` for the flow that lost the default. The speech library hook is `voice.speech-library.changed`.

## Access

`voice.call-flow` is team-scopable: `read`, `operate` (test calls to your own number) and `manage`. Global managers create global flows; a team with a create grant creates flows for its team. Provider credentials need the global `voice.provider.manage` rule.
