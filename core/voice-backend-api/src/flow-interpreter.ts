import {
  CompiledIntentSchema,
  intentPort,
  isPlainYes,
  judgeTaking,
  MAX_SPOKEN_ANSWERS,
  MIN_SPEECH_CONFIDENCE,
  noisyLineText,
  PORT_NO_ANSWER,
  PORT_NOT_UNDERSTOOD,
  type CallCommand,
  type CompiledCallFlow,
  type CompiledFlowNode,
  type InterpreterEvent,
  type InterpreterResult,
  type InterpreterState,
} from "@checkstack/voice-common";
import type {
  FlowNodeEventStep,
  FlowNodeRegistry,
  FlowNodeRunContext,
} from "./flow-node";
import { builtInMessages } from "./flow-compile";
import { historyAfter } from "./call-history";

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
  return {
    composed: state.composed[node.id],
    ...(state.outcome === undefined ? {} : { outcome: state.outcome }),
    conversation: {
      followedUp: state.followedUp ?? false,
      unanswered: state.unanswered ?? 0,
    },
    // A call compiled before a message existed still has one to speak.
    messages: {
      ...builtInMessages({ locale: flow.locale }),
      ...flow.messages,
    },
  };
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

function withPrompt(
  command: CallCommand,
  prompt: string | undefined,
): CallCommand {
  return prompt !== undefined &&
    (command.type === "gather" || command.type === "listen")
    ? { ...command, prompt }
    : command;
}

/** Run nodes from `nodeId` until one waits for input or the call ends. */
function advance({
  flow,
  state,
  nodeId,
  commands,
  nodes,
  again,
}: {
  flow: CompiledCallFlow;
  state: InterpreterState;
  nodeId: string;
  commands: CallCommand[];
  nodes: FlowNodeRegistry;
  /** How the FIRST node is asked again: without counting a retry, or with another prompt. */
  again?: { free: boolean; prompt: string | undefined };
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
        const repeat = guard === 0 ? again : undefined;
        const visits =
          (current.visits[node.id] ?? 0) + (repeat?.free ? 0 : 1);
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
          commands: [...out, withPrompt(step.command, repeat?.prompt)],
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
      // An empty prompt just listens: there is nothing to prepare.
      if (command.type === "gather" || command.type === "listen")
        return command.prompt === "" ? [] : [command.prompt];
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
 * The keys of a node, each with the outcome the call ends with there. What a
 * step does is its node type's to say, so steps of plugins are named as well.
 */
function keyOutcomes({
  flow,
  state,
  node,
  nodes,
}: {
  flow: CompiledCallFlow;
  state: InterpreterState;
  node: CompiledFlowNode;
  nodes: FlowNodeRegistry;
}) {
  const keys = "keys" in node && Array.isArray(node.keys) ? node.keys : [];
  return keys.flatMap((key: unknown) => {
    if (typeof key !== "string") return [];
    const target = flow.nodes.find((other) => other.id === node.routes[key]);
    const step =
      target &&
      nodes.get(target.type)?.enter({
        node: target,
        ctx: runContext({ flow, state, node: target }),
      });
    return [{ key, outcome: step?.kind === "end" ? step.outcome : undefined }];
  });
}

/**
 * What a re-ask after words that were not understood says: the second time in a
 * row, that the line is noisy and which keys answer.
 */
function afterMishearing({
  flow,
  state,
  node,
  commands,
  nodes,
}: {
  flow: CompiledCallFlow;
  state: InterpreterState;
  node: CompiledFlowNode;
  commands: CallCommand[];
  nodes: FlowNodeRegistry;
}): CallCommand[] {
  const noisy = noisyLineText({
    locale: flow.locale,
    keys: keyOutcomes({ flow, state, node, nodes }),
    unanswered: state.unanswered ?? 0,
  });
  return noisy === undefined ? commands : [{ type: "say", text: noisy }];
}

/** Asked this often per call; after that an unclear answer leaves the alert open. */
const MAX_CONFIRMATIONS = 2;

/**
 * Whether going on at `nodeId` takes the alert. Judged by what the steps there
 * do (their outcome), never by their type, so a plugin's step counts as well.
 */
function reachesAcknowledge({
  flow,
  state,
  nodeId,
  nodes,
}: {
  flow: CompiledCallFlow;
  state: InterpreterState;
  nodeId: string | undefined;
  nodes: FlowNodeRegistry;
}): boolean {
  let currentId = nodeId;
  for (let guard = 0; guard < MAX_NODES_PER_TURN; guard++) {
    const node = nodeById({ flow, id: currentId });
    const step =
      node &&
      nodes
        .get(node.type)
        ?.enter({ node, ctx: runContext({ flow, state, node }) });
    if (!node || !step || step.kind === "wait") return false;
    if (step.outcome === "acknowledge") return true;
    if (step.kind === "end") return false;
    currentId = node.routes[step.port];
  }
  return false;
}

/** The phrases a node lists for the answer that leads out of `port`. */
function phrasesOf({
  node,
  port,
}: {
  node: CompiledFlowNode;
  port: string;
}): string[] {
  const intents = CompiledIntentSchema.array().safeParse(
    "speech" in node ? node.speech : undefined,
  );
  const intent = intents.data?.find(
    (candidate) => intentPort({ intentId: candidate.id }) === port,
  );
  return intent ? [intent.label, ...intent.phrases] : [];
}

/**
 * An answer in words is about to take the alert. It does only when the words
 * carry it: a wrong acknowledgement silences the escalation, a wrong question
 * costs one sentence. Undefined lets it through; keys never come here.
 */
function guardAcknowledge({
  flow,
  state,
  node,
  event,
  port,
  nodes,
}: {
  flow: CompiledCallFlow;
  state: InterpreterState;
  node: CompiledFlowNode;
  event: Extract<InterpreterEvent, { type: "speech" }>;
  port: string;
  nodes: FlowNodeRegistry;
}): InterpreterResult | undefined {
  if (state.outcome === "acknowledge") return;
  if (
    !reachesAcknowledge({ flow, state, nodeId: node.routes[port], nodes })
  )
    return;
  const phrases = phrasesOf({ node, port });
  const judged = [event.text, event.matchText ?? event.text].map((text) =>
    judgeTaking({ text, phrases }),
  );
  if (judged.every((verdict) => verdict === "supported")) return;
  // What the person says now decides between ending and going on.
  const latest = judged[1]!;
  const { messages } = runContext({ flow, state, node });
  if (latest === "hang-up") {
    return finish({
      state,
      commands: [
        { type: "say", text: `${messages.stillOpen} ${messages.goodbye}` },
      ],
      outcome: "hangup",
    });
  }
  const asked = state.confirmations ?? 0;
  const entered = nodes
    .get(node.type)
    ?.enter({ node, ctx: runContext({ flow, state, node }) });
  if (
    latest !== "refused" &&
    asked < MAX_CONFIRMATIONS &&
    entered?.kind === "wait"
  ) {
    // Not a retry of the step: the question must be answerable on its last one.
    return {
      state: {
        ...state,
        unanswered: 0,
        confirming: { stepId: node.id, port },
        confirmations: asked + 1,
      },
      commands: [
        { type: "say", text: messages.confirmAcknowledge },
        withPrompt(entered.command, ""),
      ],
    };
  }
  const commands: CallCommand[] = [{ type: "say", text: messages.stillOpen }];
  const exhausted = node.routes[PORT_NOT_UNDERSTOOD];
  return askAgain({
    flow,
    state,
    node,
    nodes,
    step: {
      kind: "ask-again",
      commands,
      prompt: "",
      // A flow must not take the alert through its way out either.
      ...(reachesAcknowledge({ flow, state, nodeId: exhausted, nodes })
        ? {}
        : { exhausted: { port: PORT_NOT_UNDERSTOOD, commands } }),
    },
  });
}

/**
 * Ask the waiting node again. An answered question does not use up a retry (up
 * to `MAX_SPOKEN_ANSWERS` of them); a node out of retries leaves through the
 * port the step names for that, when it names one.
 */
function askAgain({
  flow,
  state,
  node,
  step,
  nodes,
}: {
  flow: CompiledCallFlow;
  state: InterpreterState;
  node: CompiledFlowNode;
  step: Extract<FlowNodeEventStep, { kind: "ask-again" }>;
  nodes: FlowNodeRegistry;
}): InterpreterResult {
  const given = state.answers?.[node.id] ?? 0;
  const free = step.answered === true && given < MAX_SPOKEN_ANSWERS;
  let counted = state;
  if (step.answered) {
    counted = {
      ...state,
      answers: { ...state.answers, [node.id]: given + 1 },
      unanswered: 0,
      // An answered question also forgives the retries used before it.
      visits: free ? { ...state.visits, [node.id]: 1 } : state.visits,
    };
  } else if (step.failed) {
    counted = { ...state, unanswered: (state.unanswered ?? 0) + 1 };
  }
  if (step.prompt) counted = { ...counted, followedUp: true };
  if (step.exhausted) {
    const entered = nodes
      .get(node.type)
      ?.enter({ node, ctx: runContext({ flow, state, node }) });
    if (
      entered?.kind === "wait" &&
      (state.visits[node.id] ?? 0) >= entered.maxVisits
    ) {
      return leave({
        flow,
        state: counted,
        node,
        port: step.exhausted.port,
        commands: step.exhausted.commands ?? [],
        nodes,
      });
    }
  }
  return advance({
    flow,
    state: counted,
    nodeId: node.id,
    commands: step.misheard
      ? afterMishearing({
          flow,
          state,
          node,
          commands: step.commands ?? [],
          nodes,
        })
      : (step.commands ?? []),
    nodes,
    again: { free, prompt: step.prompt },
  });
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
export function interpretCall(args: {
  flow: CompiledCallFlow;
  state: InterpreterState;
  event: InterpreterEvent;
  nodes: FlowNodeRegistry;
}): InterpreterResult {
  const result = turn(args);
  // An event that changed nothing (late, duplicated, not this node's) is not history.
  if (result.state === args.state) return result;
  const history = historyAfter({
    history: args.state.history ?? [],
    event: args.event,
    commands: result.commands,
  });
  return history.length === 0
    ? result
    : { ...result, state: { ...result.state, history } };
}

function turn({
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

  // The question whether to take the alert is answered by this event, or lapses.
  const { confirming, ...settled } = state;
  if (
    confirming?.stepId === node.id &&
    event.type === "speech" &&
    event.confidence >= MIN_SPEECH_CONFIDENCE &&
    isPlainYes({ text: event.matchText ?? event.text })
  ) {
    return leave({
      flow,
      state: { ...settled, unanswered: 0 },
      node,
      port: confirming.port,
      commands: [],
      nodes,
    });
  }

  // Nothing answered in time: every waiting node follows its `no-answer` output.
  if (event.type === "timeout") {
    return leave({
      flow,
      state: settled,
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
      return askAgain({ flow, state: settled, node, step, nodes });
    }
    case "end": {
      return finish({
        state: settled,
        commands: step.commands ?? [],
        outcome: "hangup",
      });
    }
    case "leave": {
      if (event.type === "speech") {
        const guarded = guardAcknowledge({
          flow,
          state: settled,
          node,
          event,
          port: step.port,
          nodes,
        });
        if (guarded) return guarded;
      }
      let next: InterpreterState = settled;
      let commands = step.commands ?? [];
      if (event.type === "speech" && step.port === PORT_NOT_UNDERSTOOD) {
        next = { ...settled, unanswered: (state.unanswered ?? 0) + 1 };
        // Only where the step is asked again: keys cannot be pressed elsewhere.
        const entered = definition.enter({
          node,
          ctx: runContext({ flow, state, node }),
        });
        if (
          node.routes[step.port] === node.id &&
          entered.kind === "wait" &&
          (state.visits[node.id] ?? 0) < entered.maxVisits
        ) {
          commands = afterMishearing({ flow, state, node, commands, nodes });
        }
      } else if (state.unanswered) {
        next = { ...settled, unanswered: 0 };
      }
      return leave({
        flow,
        state: next,
        node,
        port: step.port,
        commands,
        nodes,
      });
    }
  }
}
