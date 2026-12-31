import { countLabel } from "@checkstack/common";
import { VOICE_NODE_TYPES, type CompiledCallFlow } from "@checkstack/voice-common";

const MORE_ALERTS_NODE = "more-alerts";

/** The announcement, in the language of the call. `total` is at least 2. */
function announcement({ locale, total }: { locale: string; total: number }) {
  if (locale.split("-")[0] === "de")
    return `Sie haben ${countLabel({ count: total, singular: "neuen Alarm", plural: "neue Alarme" })}. Dieser Anruf betrifft den ersten. Die anderen finden Sie in Checkstack.`;
  return `You have ${countLabel({ count: total, singular: "new alert" })}. This call is about the first one. Open Checkstack for the others.`;
}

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
        text: announcement({ locale: flow.locale, total: count + 1 }),
      },
      ...nodes,
    ],
  };
}
