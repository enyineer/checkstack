import {
  compileCallFlow,
  FlowCompileError,
  interpretCall,
  understandSpeech,
  type CallConversationEngine,
  type FlowNodeRegistry,
} from "@checkstack/voice-backend-api";
import {
  clipText,
  initialInterpreterState,
  isCompiledListenNode,
  matchSpeech,
  type CallCommand,
  type CompiledCallFlow,
  type InterpreterState,
  type SpeechReply,
  type TryConversationInput,
  type TryConversationOutput,
} from "@checkstack/voice-common";
import { ORPCError } from "@orpc/server";
import { createCallResponder } from "./assistant-responder";
import { unansweredSummary } from "./no-answer";

/** What the call says in these commands; an empty question just listens. */
function saidIn(commands: readonly CallCommand[]): string[] {
  return commands.flatMap((command) => {
    if (command.type === "say") return [command.text];
    if (command.type === "gather" || command.type === "listen")
      return command.prompt === "" ? [] : [command.prompt];
    return [];
  });
}

async function compile({
  input,
  nodes,
}: {
  input: TryConversationInput;
  nodes: FlowNodeRegistry;
}): Promise<CompiledCallFlow> {
  try {
    return await compileCallFlow({
      flow: { id: "try", graph: input.graph },
      locale: input.language ?? "en",
      variables: input.variables,
      nodes,
    });
  } catch (error) {
    if (!(error instanceof FlowCompileError)) throw error;
    throw new ORPCError("BAD_REQUEST", {
      message: `The call flow cannot run: ${error.message}`,
    });
  }
}

/**
 * The conversation as it stands when the call first asks `stepId`. The flow
 * runs from its start; a step the start does not reach without keys or answers
 * is entered directly, after what the call said up to there.
 */
function opening({
  flow,
  stepId,
  nodes,
}: {
  flow: CompiledCallFlow;
  stepId: string;
  nodes: FlowNodeRegistry;
}): { state: InterpreterState; said: string[] } {
  const start = (from: string, state: InterpreterState) =>
    interpretCall({
      flow: { ...flow, entryNodeId: from },
      state,
      event: { type: "start" },
      nodes,
    });
  const whole = start(flow.entryNodeId, initialInterpreterState());
  if (whole.state.stepId === stepId)
    return { state: whole.state, said: saidIn(whole.commands) };
  const before = whole.state.history ?? [];
  const direct = start(stepId, {
    ...initialInterpreterState(),
    history: before,
  });
  return {
    state: direct.state,
    said: [...before.map((entry) => entry.text), ...saidIn(direct.commands)],
  };
}

/**
 * One turn of a `listen` step's conversation, without a phone call: the same
 * phrase matcher, responder and interpreter a call runs, over a state the
 * request carries. Writes nothing.
 */
export async function tryConversationTurn({
  input,
  nodes,
  engine,
  connectionId,
  userId,
  timeZone,
  log,
}: {
  input: TryConversationInput;
  nodes: FlowNodeRegistry;
  engine: () => CallConversationEngine | undefined;
  connectionId: () => Promise<string | undefined>;
  /** Who is trying: the assistant runs as them, within their limits. */
  userId: string;
  /** The zone of the person trying, when they saved one. */
  timeZone?: () => Promise<string | undefined>;
  log?: (message: string) => void;
}): Promise<TryConversationOutput> {
  const flow = await compile({ input, nodes });
  const step = flow.nodes.find((node) => node.id === input.stepId);
  if (!isCompiledListenNode(step) || step.mode !== "assistant") {
    throw new ORPCError("BAD_REQUEST", {
      message: "Only a listen step in assistant mode has a conversation.",
    });
  }
  const begun = input.state
    ? { state: input.state, said: [] }
    : opening({ flow, stepId: step.id, nodes });
  const finished = (state: InterpreterState) =>
    state.status !== "waiting" || state.stepId !== step.id;
  const transcript = input.transcript;
  if (transcript === undefined) {
    return { ...begun, ended: finished(begun.state) };
  }
  if (finished(begun.state)) {
    return { state: begun.state, said: [], ended: true };
  }

  const responder = createCallResponder({
    engine,
    connectionId,
    flow,
    variables: input.variables,
    locale: flow.locale,
    calleeUserId: userId,
    facts: input.facts,
    timeZone,
    history: async () => begun.state.history ?? [],
    log,
  });
  const reply = await understandSpeech({
    step,
    text: transcript,
    confidence: 1,
    responder,
  });
  const result = interpretCall({
    flow,
    state: begun.state,
    event: {
      type: "speech",
      stepId: step.id,
      text: transcript,
      confidence: 1,
      reply,
    },
    nodes,
  });
  return {
    state: result.state,
    said: [...begun.said, ...saidIn(result.commands)],
    ended: finished(result.state),
    ...outcomeOf({ reply, step, transcript, asked: await connectionId() }),
    ...(result.state.confirming
      ? {
          reason:
            "The words did not plainly take the alert, so the call asks first.",
        }
      : {}),
  };
}

function outcomeOf({
  reply,
  step,
  transcript,
  asked,
}: {
  reply: SpeechReply | undefined;
  step: Extract<CompiledCallFlow["nodes"][number], object>;
  transcript: string;
  /** The AI connection chosen for calls. */
  asked: string | undefined;
}): Pick<
  TryConversationOutput,
  "handled" | "chosen" | "reason" | "details" | "hungUp"
> {
  if (!isCompiledListenNode(step)) return {};
  const labelOf = (id: string) =>
    step.speech.find((intent) => intent.id === id)?.label;
  if (reply === undefined) {
    const matched = matchSpeech({
      text: transcript,
      confidence: 1,
      rules: step.speech,
    });
    if (matched)
      return { handled: "phrase-match", chosen: labelOf(matched.id) };
    return {
      handled: "not-heard",
      reason:
        asked === undefined
          ? "No AI connection is chosen for calls (Settings > Voice calls > Assistant), so only the step's phrases are understood."
          : "The assistant plugin is not installed, so only the step's phrases are understood.",
    };
  }
  const details = reply.details ? { details: reply.details } : {};
  switch (reply.kind) {
    case "speak": {
      return {
        handled: "answered",
        ...(reply.notUnderstood
          ? { reason: "It did not understand the words and asked about them." }
          : {}),
        ...details,
      };
    }
    case "end": {
      return { handled: "answered", hungUp: true, ...details };
    }
    case "intent": {
      return { handled: "chose", chosen: labelOf(reply.intent), ...details };
    }
    case "unanswered": {
      return {
        handled: "no-answer",
        reason: clipText({
          text: unansweredSummary({
            reason: reply.reason,
            details: reply.details,
            seconds: step.assistantSeconds,
          }),
          max: 600,
        }),
        ...details,
      };
    }
  }
}
