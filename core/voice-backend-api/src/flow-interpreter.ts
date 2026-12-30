import {
  PORT_NO_ANSWER,
  type CallCommand,
  type CompiledCallFlow,
  type CompiledFlowNode,
  type InterpreterEvent,
  type InterpreterResult,
  type InterpreterState,
} from "@checkstack/voice-common";
import type { FlowNodeRegistry, FlowNodeRunContext } from "./flow-node";

/** Guards against a loop through nodes that never wait for input. */
const MAX_NODES_PER_TURN = 200;

/** End the call. A decision a node recorded wins over the fallback outcome. */
function finish({
  state,
  commands,
  outcome,
}: {
  state: InterpreterState;
  commands: CallCommand[];
  outcome: NonNullable<InterpreterState["outcome"]>;
}): InterpreterResult {
  const final = state.outcome ?? outcome;
  return {
    state: { ...state, status: "done", stepId: undefined, outcome: final },
    commands: [
      ...commands,
      { type: "outcome", outcome: final },
      { type: "hangup" },
    ],
  };
}

function nodeById({
  flow,
  id,
}: {
  flow: CompiledCallFlow;
  id: string | undefined;
}): CompiledFlowNode | undefined {
  return id === undefined
    ? undefined
    : flow.nodes.find((node) => node.id === id);
}

function runContext({
  flow,
  state,
  node,
}: {
  flow: CompiledCallFlow;
  state: InterpreterState;
  node: CompiledFlowNode;
}): FlowNodeRunContext {
  return { composed: state.composed[node.id], messages: flow.messages };
}

/**
 * Leave a node through an output port: run the node it leads to, or end the
 * call when the port is unconnected (an end port, or a flow that skipped
 * validation). Running out of answers ends as a timeout.
 */
function leave({
  flow,
  state,
  node,
  port,
  commands,
  nodes,
}: {
  flow: CompiledCallFlow;
  state: InterpreterState;
  node: CompiledFlowNode;
  port: string;
  commands: CallCommand[];
  nodes: FlowNodeRegistry;
}): InterpreterResult {
  const target = node.routes[port];
  if (target === undefined) {
    return finish({
      state,
      commands,
      outcome: port === PORT_NO_ANSWER ? "timeout" : "hangup",
    });
  }
  return advance({ flow, state, nodeId: target, commands, nodes });
}

/** Run nodes from `nodeId` until one waits for input or the call ends. */
function advance({
  flow,
  state,
  nodeId,
  commands,
  nodes,
}: {
  flow: CompiledCallFlow;
  state: InterpreterState;
  nodeId: string;
  commands: CallCommand[];
  nodes: FlowNodeRegistry;
}): InterpreterResult {
  let currentId = nodeId;
  let current = state;
  let out = commands;
  for (let guard = 0; guard < MAX_NODES_PER_TURN; guard++) {
    const node = nodeById({ flow, id: currentId });
    // A node that is gone, or whose type is no longer installed, ends the call.
    const definition = node ? nodes.get(node.type) : undefined;
    if (!node || !definition)
      return finish({ state: current, commands: out, outcome: "hangup" });
    const step = definition.enter({
      node,
      ctx: runContext({ flow, state: current, node }),
    });
    switch (step.kind) {
      case "leave": {
        out = [...out, ...(step.commands ?? [])];
        if (step.outcome !== undefined)
          current = { ...current, outcome: step.outcome };
        const target = node.routes[step.port];
        if (target === undefined)
          return finish({ state: current, commands: out, outcome: "hangup" });
        currentId = target;
        break;
      }
      case "end": {
        return finish({
          state: current,
          commands: [...out, ...(step.commands ?? [])],
          outcome: step.outcome,
        });
      }
      case "wait": {
        const visits = (current.visits[node.id] ?? 0) + 1;
        // The retry limit: asked more often than the node allows ends the call.
        if (visits > step.maxVisits) {
          return finish({ state: current, commands: out, outcome: "timeout" });
        }
        return {
          state: {
            ...current,
            status: "waiting",
            stepId: node.id,
            visits: { ...current.visits, [node.id]: visits },
          },
          commands: [...out, step.command],
        };
      }
    }
  }
  return finish({ state: current, commands: out, outcome: "hangup" });
}

/**
 * What the call says from node `nodeId` until it next waits for the callee or
 * ends, so that it can be prepared before the call gets there.
 */
export function textsFrom({
  flow,
  state,
  nodeId,
  nodes,
}: {
  flow: CompiledCallFlow;
  state: InterpreterState;
  nodeId: string;
  nodes: FlowNodeRegistry;
}): string[] {
  return advance({ flow, state, nodeId, commands: [], nodes }).commands.flatMap(
    (command) => {
      if (command.type === "say") return [command.text];
      if (command.type === "gather" || command.type === "listen")
        return [command.prompt];
      return [];
    },
  );
}

/** The node awaiting input, when the event is about it. */
function waitingNode({
  flow,
  state,
  stepId,
}: {
  flow: CompiledCallFlow;
  state: InterpreterState;
  stepId: string;
}): CompiledFlowNode | undefined {
  if (state.status !== "waiting" || state.stepId !== stepId) return undefined;
  return nodeById({ flow, id: stepId });
}

/**
 * The call state machine: `(flow, state, event) -> { state, commands }`.
 * Pure and provider-agnostic; every provider that runs a flow in-process
 * (SIP) or maps a webhook onto it (Twilio) drives this. It knows no node
 * kind: every node is run by the node type registered under its `type`
 * (looked up in `nodes`), which says what to do on entering it and with each
 * answer. Events for a node that is not the one being waited for, and events
 * after the call is done, are ignored (a late duplicate webhook is harmless).
 */
export function interpretCall({
  flow,
  state,
  event,
  nodes,
}: {
  flow: CompiledCallFlow;
  state: InterpreterState;
  event: InterpreterEvent;
  nodes: FlowNodeRegistry;
}): InterpreterResult {
  if (state.status === "done") return { state, commands: [] };

  if (event.type === "hangup") {
    const outcome = state.outcome ?? "hangup";
    return {
      state: { ...state, status: "done", stepId: undefined, outcome },
      commands: [{ type: "outcome", outcome }],
    };
  }

  if (event.type === "start") {
    if (state.status !== "idle") return { state, commands: [] };
    return advance({
      flow,
      state: { ...state, composed: event.composed ?? state.composed },
      nodeId: flow.entryNodeId,
      commands: [],
      nodes,
    });
  }

  const node = waitingNode({ flow, state, stepId: event.stepId });
  const definition = node ? nodes.get(node.type) : undefined;
  if (!node || !definition) return { state, commands: [] };

  // Nothing answered in time: every waiting node follows its `no-answer` output.
  if (event.type === "timeout") {
    return leave({
      flow,
      state,
      node,
      port: PORT_NO_ANSWER,
      commands: [],
      nodes,
    });
  }

  const step = definition.onEvent({
    node,
    event,
    ctx: runContext({ flow, state, node }),
  });
  switch (step.kind) {
    case "ignore": {
      return { state, commands: [] };
    }
    case "ask-again": {
      return advance({
        flow,
        state,
        nodeId: node.id,
        commands: step.commands ?? [],
        nodes,
      });
    }
    case "leave": {
      return leave({
        flow,
        state,
        node,
        port: step.port,
        commands: step.commands ?? [],
        nodes,
      });
    }
  }
}
