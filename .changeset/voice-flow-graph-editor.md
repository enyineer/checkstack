---
"@checkstack/voice-common": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-frontend": minor
"@checkstack/voice-sip-backend": minor
"@checkstack/voice-twilio-backend": minor
---

Call flows are graphs and the call builder is a flow editor. A flow is `{ nodes, edges, entryNodeId }`: Say, Ask for a key, Listen, Pause, Acknowledge/Decline and Hang up nodes, each with named outputs (one per key, "No answer", "Other key", "Done", one per spoken answer) that you connect to the next node. A loop must pass through a question or listen node, which has a retry limit; past it the call ends as a timeout. On a tablet or desktop the editor is an `@xyflow/react` canvas with an inspector, a node palette, auto layout and drag, tap or picker connections; on a phone it is an outline with a picker per output and a bottom sheet, plus a read-only pinch-zoom overview. Validation errors are structured (`{ nodeId?, port?, code, message }`), shown on the node and the output, and block Save. The interpreter, compiler, preview script, default flow, SIP and Twilio drivers and the assistant responder work on the graph; the assistant picks one of a listen node's spoken answers.

Voice has not shipped, so there is no data migration for flow JSON, and the stored and API shape changes freely: from `steps` to `graph` (`createCallFlow`, `updateCallFlow`, `getCallFlow`, `testCall`; `nodeCount` replaces `stepCount` in the list), `CompiledCallFlow.steps` becomes `nodes` with `entryNodeId`, `InterpreterState.repeats` becomes `visits`, and `SpeechReply` uses `{ kind: "intent", intent }`. The `call_flows.steps` column is renamed to `graph` by a new migration that re-seeds the default flow in the new shape.
