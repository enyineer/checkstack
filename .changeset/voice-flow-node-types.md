---
"@checkstack/voice-common": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-frontend": minor
"@checkstack/voice-sip-backend": minor
"@checkstack/voice-twilio-backend": minor
---

Call flow node types are open: a plugin contributes a node type (its configuration, its output ports, how it compiles and how it runs) and the flow editor renders it like a built-in one. The six built-in node types (`voice.say`, `voice.keypress`, `voice.listen`, `voice.pause`, `voice.action`, `voice.hangup`) are contributed by the voice plugin through the very same extension point. The voice platform was never released before this change, so no released API breaks; the list below is what an author of the unreleased drafts must change, and stored data is migrated.

New for plugin authors:
- `flowNodeTypeExtensionPoint` (`voice.flowNodeType`, one verb `register`) and `defineFlowNodeType` in `@checkstack/voice-backend-api`: a node type has a `Versioned` `config` (nodes are stored flat with a `configVersion`, so a later schema version migrates stored flows), ports declared as data derived from the configuration, `compile`, `enter` and `onEvent`, `Text` labels, an icon and a category. Registry: owned (`voice.flowNodeType`, ids qualified `<pluginId>.<id>`), a duplicate throws naming both plugins, node types leave with their plugin.
- `defineFlowNodeEditor` and `FlowNodeEditorSlot` in `@checkstack/voice-common`: an optional editor for a node type; without one the inspector renders a generic form from the type's JSON Schema.
- New RPCs `listFlowNodeTypes` (the catalog the editor renders: labels, icons, ports, JSON Schema, defaults), `validateFlow` (checks a draft against every node type's schema) and `previewFlow` (the readable script of a draft).

What an author of the unreleased drafts must change:
- A flow node is an envelope (`id`, `type`, `position?`, `endPorts?`, `configVersion?`) plus the fields of its node type, and `type` is a qualified node type id. `FlowNode`, `FlowNodeType`, `FLOW_NODE_TYPES`, `SayNode`, `KeypressNode`, `ListenNode`, `PauseNode`, `ActionNode`, `HangupNode`, `NODE_KINDS_WITH_PORTS` and the per-kind compiled node schemas are replaced by the loose envelope, `VOICE_NODE_TYPES`, the per-type config schemas (`SayConfigSchema`, ...) and `isCompiledListenNode`.
- The compiler, interpreter, flow validator and preview take the node type registry: `compileCallFlow({ flow, locale, variables, nodes })` and `previewCallScript({ ..., nodes })` are async, `interpretCall({ flow, state, event, nodes })`, `validateCallFlow({ graph, catalog, configIssues? })` (structure only; `validateFlowGraph({ graph, nodes })` also checks every node's configuration). They moved from `@checkstack/voice-common` to `@checkstack/voice-backend-api`. The pure graph edits (`newFlowNode`, `replaceNode`, `outlineOrder`, `autoLayout`, ...) and `outputPortsOf` take a `FlowNodeCatalog`.
- `PlaceCallArgs` (a provider's `placeCall`) gains `flowNodes` and `VoiceProviderHost` gains `flowNodes`: hand it to `interpretCall`. `CompiledFlowNode` is `{ id, type, routes, endPorts, compose?, ...the node type's fields }`. A listen node is read with `isCompiledListenNode`.
- `ScriptLine.kind` is the verb the node type chose ("Says", "Asks") instead of a closed enum.

Migration `0007_qualify_flow_node_types` rewrites the unqualified node type ids (`say` to `voice.say`, and so on) of every stored flow (`call_flows.graph`) and every stored call (`call_records.compiled_flow`); it is idempotent and leaves a node of any other type untouched. A saved flow that uses a node type whose plugin was uninstalled keeps the node (the editor and the validator report it, and saving is refused), and a call that would use it speaks the built-in default flow instead of failing.
