import {
  FALLBACK_LOCALE,
  type FlowGraph,
  type FlowLanguage,
} from "./call-flow";
import { VOICE_NODE_TYPES } from "./voice-nodes";

const TEXTS: Record<
  FlowLanguage,
  { alert: string; acknowledged: string; escalating: string }
> = {
  en: {
    alert:
      "Checkstack alert: {{problem.title}} on {{system.name}}. Press 1 to acknowledge, press 2 to escalate to the next person, press 9 to repeat.",
    acknowledged: "Acknowledged. Thank you.",
    escalating: "Escalating to the next person. Thank you.",
  },
  de: {
    alert:
      "Checkstack-Alarm: {{problem.title}} auf {{system.name}}. Drücken Sie die 1 zum Bestätigen, die 2 zum Weiterleiten an die nächste Person und die 9 zum Wiederholen.",
    acknowledged: "Bestätigt. Vielen Dank.",
    escalating: "Ich leite an die nächste Person weiter. Vielen Dank.",
  },
};

/** The built-in alert call, and the start of a new flow, in a flow language. */
export function defaultCallFlowGraph({
  language = FALLBACK_LOCALE,
}: { language?: FlowLanguage } = {}): FlowGraph {
  const texts = TEXTS[language];
  return {
    entryNodeId: "alert",
    nodes: [
      {
        id: "alert",
        type: VOICE_NODE_TYPES.keypress,
        prompt: { [language]: texts.alert },
        keys: ["1", "2", "9"],
        timeoutSeconds: 8,
        maxRetries: 2,
      },
      {
        id: "acknowledge",
        type: VOICE_NODE_TYPES.action,
        action: "acknowledge",
        confirm: { [language]: texts.acknowledged },
      },
      {
        id: "escalate",
        type: VOICE_NODE_TYPES.action,
        action: "escalate",
        confirm: { [language]: texts.escalating },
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

/** One step that asks for a key, still without a text, then hang up. */
export function blankCallFlowGraph({
  language,
}: {
  language: FlowLanguage;
}): FlowGraph {
  return {
    entryNodeId: "ask",
    nodes: [
      {
        id: "ask",
        type: VOICE_NODE_TYPES.keypress,
        prompt: { [language]: "" },
        keys: ["1"],
        timeoutSeconds: 8,
        maxRetries: 2,
      },
      { id: "hangup", type: VOICE_NODE_TYPES.hangup },
    ],
    edges: ["1", "no-answer", "invalid"].map((port) => ({
      from: { nodeId: "ask", port },
      to: "hangup",
    })),
  };
}
