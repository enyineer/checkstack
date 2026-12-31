import type { CheckstackClient } from "@checkstack/sdk";
import {
  VOICE_NODE_TYPES,
  type FlowGraph,
} from "@checkstack/voice-common";

/**
 * The call flows the escalation policies refer to. The flagship flow is the
 * one the call-flow editor screenshots show: an assistant-written incident
 * summary, then "press 1 to acknowledge, 2 to escalate to the next person, 9 to
 * repeat", with a no-answer branch that says so and hangs up. The two outcome
 * cards (Acknowledge, Escalate) are terminal: they end the call themselves.
 */
export const CRITICAL_FLOW_NAME = "Critical incident call";

export function criticalFlowGraph(): FlowGraph {
  return {
    entryNodeId: "summary",
    nodes: [
      {
        id: "summary",
        type: VOICE_NODE_TYPES.say,
        position: { x: 0, y: 140 },
        source: "assistant",
        text: {},
        instruction: {
          en: "Summarize the incident for the engineer on call in two short sentences: what is failing, since when, and who is affected.",
        },
        fallback: {
          en: "Checkstack critical alert: {{problem.title}} on {{system.name}}.",
        },
        maxWords: 40,
        budgetSeconds: 6,
      },
      {
        id: "ask",
        type: VOICE_NODE_TYPES.keypress,
        position: { x: 300, y: 90 },
        prompt: {
          en: "Press 1 to acknowledge. Press 2 to escalate to the next person. Press 9 to hear it again.",
        },
        keys: ["1", "2", "9"],
        timeoutSeconds: 8,
        maxRetries: 2,
      },
      {
        id: "acknowledge",
        type: VOICE_NODE_TYPES.action,
        position: { x: 640, y: -60 },
        action: "acknowledge",
        confirm: { en: "Acknowledged. You are now the responder." },
      },
      {
        id: "escalate",
        type: VOICE_NODE_TYPES.action,
        position: { x: 640, y: 100 },
        action: "escalate",
        confirm: { en: "Escalating to the next person." },
      },
      {
        id: "unanswered",
        type: VOICE_NODE_TYPES.say,
        position: { x: 640, y: 270 },
        source: "fixed",
        text: {
          en: "We could not reach you.",
        },
      },
      {
        id: "bye",
        type: VOICE_NODE_TYPES.hangup,
        position: { x: 960, y: 270 },
        text: { en: "Goodbye." },
      },
    ],
    edges: [
      { from: { nodeId: "summary", port: "next" }, to: "ask" },
      { from: { nodeId: "ask", port: "1" }, to: "acknowledge" },
      { from: { nodeId: "ask", port: "2" }, to: "escalate" },
      { from: { nodeId: "ask", port: "9" }, to: "summary" },
      { from: { nodeId: "ask", port: "no-answer" }, to: "unanswered" },
      { from: { nodeId: "ask", port: "invalid" }, to: "ask" },
      { from: { nodeId: "unanswered", port: "next" }, to: "bye" },
    ],
  };
}

export async function seedCallFlows({
  client,
  paymentsTeamId,
}: {
  client: CheckstackClient;
  paymentsTeamId: string;
}): Promise<{ criticalFlowId: string; defaultFlowId: string }> {
  const existing = await client.voice.listCallFlows();
  const defaultFlow = existing.flows.find((f) => f.isDefault);
  if (!defaultFlow) throw new Error("The voice plugin has no default call flow");
  const critical = await client.voice.createCallFlow({
    name: CRITICAL_FLOW_NAME,
    graph: criticalFlowGraph(),
    teamId: paymentsTeamId,
  });
  return { criticalFlowId: critical.id, defaultFlowId: defaultFlow.id };
}
