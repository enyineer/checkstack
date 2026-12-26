---
"@checkstack/voice-common": major
"@checkstack/voice-backend-api": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-frontend": minor
---

A call now ends only at a Hang up node (or an outcome card), never through a setting on an output. In the editor, "Hang up here" is replaced by "Add hang up node here" (picker) and "Add hang up node" (canvas), which create a Hang up node and connect the output to it; several outputs can share one Hang up node. Migration `0008_hangup_nodes_for_end_ports` converts every stored flow: each end port becomes an edge to one shared, silent Hang up node and `endPorts` is dropped (idempotent). The default flow gains a Hang up node. An unconnected output still ends a call at run time as a safety net for stored calls; a call that used to end at "No answer" now records the outcome `hangup` (it was `timeout`).

BREAKING CHANGES:

- `endPorts` is removed from flow nodes and from compiled flow nodes: connect the output to a Hang up node instead.
- `endAt` is removed from `@checkstack/voice-common`: use `connect` to a Hang up node (the editor's `applyDestination` with the `hangup` choice does it).
- `destinationOf` no longer returns `"end"`: an output leads to a node id or is not connected (`undefined`).
- The validator reports an unconnected output as an error whose message tells you to connect it to a Hang up node.
