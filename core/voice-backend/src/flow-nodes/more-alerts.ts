import { countLabel } from "@checkstack/common";
import { VOICE_NODE_TYPES, type CompiledCallFlow } from "@checkstack/voice-common";

const MORE_ALERTS_NODE = "more-alerts";

/** The flow with one sentence in front about the alerts that get no call of their own. */
export function announceMoreAlerts({
  flow,
  count,
}: {
  flow: CompiledCallFlow;
  count: number;
}): CompiledCallFlow {
  // A redial starts from the flow of the call before, which may announce others.
  const before = flow.nodes.find((node) => node.id === MORE_ALERTS_NODE);
  const entryNodeId = before?.routes.next ?? flow.entryNodeId;
  const nodes = flow.nodes.filter((node) => node.id !== MORE_ALERTS_NODE);
  if (count === 0) return { ...flow, entryNodeId, nodes };
  return {
    ...flow,
    entryNodeId: MORE_ALERTS_NODE,
    nodes: [
      {
        id: MORE_ALERTS_NODE,
        type: VOICE_NODE_TYPES.say,
        routes: { next: entryNodeId },
        text: `You have ${countLabel({ count: count + 1, singular: "new alert" })}. This call is about the first one. Open Checkstack for the others.`,
      },
      ...nodes,
    ],
  };
}
