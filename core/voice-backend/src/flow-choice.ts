import {
  defaultCallFlowGraph,
  FALLBACK_LOCALE,
  type FlowGraph,
  type FlowLanguage,
} from "@checkstack/voice-common";

export interface FlowCandidate {
  id: string;
  teamId: string | null;
  isDefault: boolean;
  language: FlowLanguage;
  graph: FlowGraph;
}

export type FlowSource =
  "requested" | "team-default" | "global-default" | "built-in";

export interface ChosenFlow {
  id: string | null;
  graph: FlowGraph;
  /** The language the call speaks and listens in. */
  language: FlowLanguage;
  source: FlowSource;
}

/**
 * Which flow a call runs, in the platform's resolution order: the flow the
 * caller asked for (an escalation step's flow), then the default of the team,
 * then the global default, then the built-in default text (so a call can never
 * be left without a script, even if the seeded default was deleted).
 */
export function chooseFlow({
  flows,
  requestedFlowId,
  teamId,
}: {
  flows: readonly FlowCandidate[];
  requestedFlowId?: string;
  teamId?: string;
}): ChosenFlow {
  const requested = requestedFlowId
    ? flows.find((flow) => flow.id === requestedFlowId)
    : undefined;
  if (requested)
    return {
      id: requested.id,
      graph: requested.graph,
      language: requested.language,
      source: "requested",
    };
  const teamDefault = teamId
    ? flows.find((flow) => flow.teamId === teamId && flow.isDefault)
    : undefined;
  if (teamDefault)
    return {
      id: teamDefault.id,
      graph: teamDefault.graph,
      language: teamDefault.language,
      source: "team-default",
    };
  const globalDefault = flows.find(
    (flow) => flow.teamId === null && flow.isDefault,
  );
  if (globalDefault) {
    return {
      id: globalDefault.id,
      graph: globalDefault.graph,
      language: globalDefault.language,
      source: "global-default",
    };
  }
  return {
    id: null,
    graph: defaultCallFlowGraph(),
    language: FALLBACK_LOCALE,
    source: "built-in",
  };
}
