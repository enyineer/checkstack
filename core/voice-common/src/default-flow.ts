import type { FlowGraph } from "./call-flow";
import { VOICE_NODE_TYPES } from "./voice-nodes";

/**
 * The default flow, seeded as the global default and offered as the starting
 * point of every new flow. The text is the platform's contract with people
 * woken by a call: keep it short and unambiguous.
 *
 * Press 1 acknowledges, 2 declines, 9 (or no answer, or another key) asks
 * again, at most twice; past that the call ends as a timeout.
 */
export const DEFAULT_CALL_FLOW_NAME = "Default alert call";

export function defaultCallFlowGraph(): FlowGraph {
  return {
    entryNodeId: "alert",
    nodes: [
      {
        id: "alert",
        type: VOICE_NODE_TYPES.keypress,
        prompt: {
          en: "Checkstack alert: {{problem.title}} on {{system.name}}. Press 1 to acknowledge, press 2 to escalate to the next person, press 9 to repeat.",
        },
        keys: ["1", "2", "9"],
        timeoutSeconds: 8,
        maxRetries: 2,
      },
      {
        id: "acknowledge",
        type: VOICE_NODE_TYPES.action,
        action: "acknowledge",
        confirm: { en: "Acknowledged. Thank you." },
      },
      {
        id: "escalate",
        type: VOICE_NODE_TYPES.action,
        action: "escalate",
        confirm: { en: "Escalating to the next person. Thank you." },
      },
      // Not answering ends the call here; outcome cards end it themselves.
      { id: "hangup", type: VOICE_NODE_TYPES.hangup },
    ],
    edges: [
      { from: { nodeId: "alert", port: "1" }, to: "acknowledge" },
      { from: { nodeId: "alert", port: "2" }, to: "escalate" },
      { from: { nodeId: "alert", port: "9" }, to: "alert" },
      { from: { nodeId: "alert", port: "no-answer" }, to: "hangup" },
      { from: { nodeId: "alert", port: "invalid" }, to: "alert" },
    ],
  };
}
