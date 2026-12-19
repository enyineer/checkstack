# WPX status: voice-flow (call-flow node type extension point)

## Changed APIs (old -> new)

- Node model: `FlowNodeSchema` was a closed discriminated union of six kinds. Now a node is an envelope (`id`, `type`, `position?`, `endPorts?`, `configVersion?`) plus the fields of its node type stored flat (`z.looseObject`). `type` is a qualified node type id. Removed: `FlowNodeType`, `FLOW_NODE_TYPES`, `SayNode`...`HangupNode`, `NODE_KINDS_WITH_PORTS`, per-kind compiled schemas. Added (voice-common `voice-nodes.ts`): `VOICE_NODE_TYPES`, per-type config schemas, compiled field schemas, port data, `isCompiledListenNode`, `builtInFlowNodeTypeInfos`.
- Extension point: `flowNodeTypeExtensionPoint` (`voice.flowNodeType`, one verb `register`) + `defineFlowNodeType` in voice-backend-api (`flow-node.ts`). Definition = `RegistryDefinition` (Text label/description, icon, category, order, stability, `Versioned` config) + ports as DATA (`PortDeclaration<Text>`), `asksCaller`, `recordsOutcome`, `textFields`, variants, `compiled` schema, `compile`, `enter`, `onEvent`, `describe`, `validate`, `spokenTexts`. Registry: `createOwnedRegistry` named `voice.flowNodeType`, `idMode: "prefix"` (ids `<pluginId>.<id>`), boot audit (id pattern, port declarations, catalog entry buildable).
- Built-ins (`voice.say|keypress|listen|pause|action|hangup`) are registered by voice-backend through `flowNodeTypeExtensionFor` - the same function the plugin extension point uses (guarded).
- Moved voice-common -> voice-backend-api and now take the registry: `compileCallFlow({flow,locale,variables,nodes})` (async), `interpretCall({flow,state,event,nodes})`, `previewCallScript({...,nodes})` (async), new `validateFlowGraph({graph,nodes})` (async, per-node `Versioned` migration + type `validate`), `normalizeFlowGraph`, `parseNodeConfig`, `builtInMessages`, `FlowCompileError({message,nodeId})`. voice-common keeps pure, registry-free code: `validateCallFlow({graph, catalog, configIssues?})`, graph edits with a `FlowNodeCatalog`, `outputPortsOf({node,catalog})`, `resolvePorts`, `nodeTitle`, `paletteItemsOf`.
- `PlaceCallArgs.flowNodes` and `VoiceProviderHost.flowNodes` (providers hand them to `interpretCall`). SIP/Twilio updated (runtime import of voice-common added as dependency; `voice-backend` devDependency for tests, `@checkstack/voice-backend/flow-nodes` export for test registries).
- RPC: new `listFlowNodeTypes`, `validateFlow`, `previewFlow` (instanceAccess `by: "type"`, read/manage rules). `createCallFlow` AI description points at `listFlowNodeTypes`. Settings page `aiTools` lists the two new reads.
- Persisted config versions: nodes carry `configVersion` (absent = 1); `newFlowNode` stamps the type's version; save returns/stores the graph normalized (migrated + defaulted); `getCallFlow` migrates on read.
- Frontend: `FlowNodeEditorSlot` + `defineFlowNodeEditor` (voice-common), `FlowNodeTypes` context in the editor; palette, icons, ports, summaries, inspector come from the served catalog; type without an editor gets `DynamicForm` from its JSON Schema; the six built-in editors (`builtin-editors.tsx`) register in the slot via the plugin `extensions`. `node-kinds.ts` and `PALETTE` removed. Validation = local structure + debounced `validateFlow`; preview = debounced `previewFlow`. `ScriptLine.kind` is now a free verb.
- Calls: a saved flow that cannot compile (node type left with its plugin) makes the call speak the built-in default (warning logged, `compile-for-call.ts`); a draft test call gets a 400.

## Migration (data) and the populated-DB check

`core/voice-backend/drizzle/0007_qualify_flow_node_types.sql` (generated with `generate --custom`, journal/snapshot by drizzle): rewrites `type` of every node in `call_flows.graph` and `call_records.compiled_flow` (`say` -> `voice.say`, ...). Idempotent; other qualified types and malformed rows untouched. Verified on a real throwaway Postgres 16 with populated rows (old types, mixed old + `other.thing`, already-qualified, malformed `nodes`, a stored compiled flow), run twice: only the six legacy ids changed, order kept. The 0003 seed test now asserts the seed equals the default flow after qualification.

## Guards added

- `scripts/flow-node-types-open.test.ts`: the generic flow machinery (voice-backend-api, voice-backend outside `flow-nodes/`, voice-frontend outside `builtin-editors.tsx`, SIP/Twilio, voice-common generic files) names no built-in node type and has no `switch (node.type)`; the extension point is backed by the owned registry named after it; built-ins and plugins register through the same function.
- `voice-common/src/ports.test.ts` (rewritten): every node type declares ports; validator reports each as unconnected.
- Existing registry-owned guard already covers `core/voice-backend-api` via its paired `core/voice-backend` (no edit needed).

## Tests

- voice-common: ports/graph/validate/slot/template (70), voice-backend: `flow-nodes/built-in.test.ts` (27, interpreter behavior re-created, see below), `flow-nodes/plugin-node.test.ts` (fixture plugin `flowtest.menu`, v1->v2 migration, uninstall, duplicate, RPC list/validate/preview, authz), `compile-for-call.test.ts`; adapted existing call-state/compose/assistant-responder/sweep/prerender/flow-choice/provider-host/router tests; SIP (105) and Twilio (46) tests adapted to the registry; frontend: fixture node type rendered generically (palette order + description, add from defaults, ports on card, generic inspector form edits, plugin editor takes over, uninstalled type, phone outline), pages tests run through the new RPCs.
- NOTE: while moving files I deleted `core/voice-common/src/interpreter.test.ts` (untracked, no copy existed). Its coverage is re-created from the interpreter semantics in `flow-nodes/built-in.test.ts` (keypress/listen/say/pause/action/hangup, retries, timeout, assistant replies, composed text, loops, unknown type).

## Docs / changesets / templates

- `docs/.../developer-guide/backend/voice.md`: model, ports-as-data, catalog, validation, interpreter step protocol, new "Contributing a flow node type" how-to (backend + frontend, runnable), editor, providers' `flowNodes`; `voice-sip-provider.md`; user guide `call-flows.md` (node types plugins add, uninstalled node, checks). No em-dashes. docs-index NOT regenerated (per brief); changeset `voice-flow-node-types-docs-index.md` (patch ai-backend) added.
- Changesets: `.changeset/voice-flow-node-types.md` (minor for the six voice packages; heading is not `BREAKING CHANGES:` because that heading requires a major bump and the voice packages were never released).
- Scaffolder: no voice template exists in `core/scripts/src/templates`; nothing to update.

## Considered and accepted

- Provider command set (`say|gather|listen|pause|hangup|outcome`) stays closed: it is the wire protocol every provider implements; a node type composes these commands. A new command kind would need every provider changed, so it is not part of this extension point.
- Config validation of plugin node types in the editor is server-side (`validateFlow`, debounced) while structure checks stay instant and local: a plugin's zod schema cannot travel to the browser. Save is validated again by the backend.
- `compose` (assistant-written text): generic envelope field on compiled nodes; the composed text replaces the compiled `text` field (documented), no per-type code in the platform.
- Provider/engines overlap: `PlaceCallArgs`, `VoiceProviderHost`, SIP/Twilio imports and `fake-host.ts` default provider id were edited minimally (mechanical) in files the VOICE-ENGINES agent also owns; both compile and test green at the end.

## Not done

Nothing open. (Not run: `voice.it.test.ts` and the SIP/Twilio `*.it.test.ts` integration lanes need live services; their node type literals and registry arguments were updated and type-check.)
